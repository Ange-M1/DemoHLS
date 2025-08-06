class LiveStreamer {
    constructor() {
        this.mediaRecorder = null;
        this.stream = null;
        this.segments = [];
        this.segmentIndex = 0;
        this.isRecording = false;
        this.startTime = null;
        this.segmentInterval = null;
        this.timeInterval = null;
        this.segmentDuration = 6000; // Durée des segments en ms (2 secondes)
        this.restartDelay = 10; // Délai pour redémarrer MediaRecorder
        this.manifestContent = `#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:2\n#EXT-X-MEDIA-SEQUENCE:0\n`;
        this.savedCount = 0;
        this.totalSizeBytes = 0;
        this.serverUrl = 'http://localhost/demo/save_stream.php';

        this.initElements();
        this.initIndexedDB();
    }

    initElements() {
        this.videoPlayer = document.getElementById('videoPlayer');
        this.startButton = document.getElementById('startLive');
        this.endButton = document.getElementById('endLive');
        this.status = document.getElementById('status');
        this.segmentCount = document.getElementById('segmentCount');
        this.recordingTime = document.getElementById('recordingTime');
        this.savedCountEl = document.getElementById('savedCount');
        this.totalSizeEl = document.getElementById('totalSize');
        this.saveLog = document.getElementById('saveLog');

        if (!this.startButton || !this.videoPlayer) {
            console.error('Missing required elements:', { startButton: !!this.startButton, videoPlayer: !!this.videoPlayer });
            this.addLogEntry('Erreur : Éléments HTML manquants (startLive ou videoPlayer)');
            return;
        }

        this.videoPlayer.style.transform = 'scaleX(-1)';
        this.startButton.addEventListener('click', () => {
            console.log('Start Live button clicked');
            this.startLive();
        });
        this.endButton.addEventListener('click', () => this.endLive());
    }

    async initIndexedDB() {
        return new Promise((resolve, reject) => {
            const request = indexedDB.open('LiveStreamDB', 1);
            request.onerror = () => {
                console.error('IndexedDB error:', request.error);
                reject(request.error);
            };
            request.onsuccess = () => {
                this.db = request.result;
                this.addLogEntry('IndexedDB initialisé avec succès');
                resolve();
            };
            request.onupgradeneeded = (event) => {
                const db = event.target.result;
                if (!db.objectStoreNames.contains('segments')) {
                    db.createObjectStore('segments', { keyPath: 'id' });
                }
                if (!db.objectStoreNames.contains('manifests')) {
                    db.createObjectStore('manifests', { keyPath: 'id' });
                }
            };
        });
    }

    async startLive() {
        try {
            console.log('Starting live stream...');
            this.addLogEntry('Démarrage du live...');

            this.segments = [];
            this.segmentIndex = 0;
            this.savedCount = 0;
            this.totalSizeBytes = 0;
            this.manifestContent = `#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:2\n#EXT-X-MEDIA-SEQUENCE:0\n`;

            console.log('Requesting media devices...');
            this.stream = await navigator.mediaDevices.getUserMedia({
                video: { width: 1280, height: 720, frameRate: 30, facingMode: 'user' },
                audio: true
            });
            console.log('Media stream obtained');

            this.videoPlayer.srcObject = this.stream;

            const options = {
                mimeType: 'video/webm;codecs=vp8,opus',
                videoBitsPerSecond: 2000000,
                audioBitsPerSecond: 128000
            };

            console.log('Initializing MediaRecorder...');
            this.mediaRecorder = new MediaRecorder(this.stream, options);
            this.setupRecorder();

            console.log('Sending initial manifest...');
            await this.sendManifestToServer();

            console.log('Starting MediaRecorder...');
            this.mediaRecorder.start();
            this.startSegmentation();
            this.updateUI(true);

            this.addLogEntry('Enregistrement live démarré - Envoi au serveur');

        } catch (error) {
            console.error('Error in startLive:', error);
            this.status.textContent = 'Erreur : Impossible d\'accéder à la caméra ou au micro';
            this.addLogEntry('Erreur : ' + error.message);
        }
    }

    setupRecorder() {
        let chunks = [];

        this.mediaRecorder.ondataavailable = (event) => {
            if (event.data.size > 0) {
                chunks.push(event.data);
            }
        };

        this.mediaRecorder.onstop = async () => {
            if (chunks.length > 0) {
                const blob = new Blob(chunks, { type: 'video/webm' });
                await this.createSegment(blob);
                chunks = [];
            }
        };
    }

    startSegmentation() {
        this.startTime = Date.now();
        this.isRecording = true;

        this.segmentInterval = setInterval(() => {
            if (this.mediaRecorder && this.mediaRecorder.state === 'recording') {
                this.mediaRecorder.stop();
                setTimeout(() => {
                    if (this.isRecording) {
                        this.mediaRecorder.start();
                    }
                }, this.restartDelay);
            }
        }, this.segmentDuration);

        this.timeInterval = setInterval(() => {
            this.updateRecordingTime();
        }, 10000);
    }

    async createSegment(blob) {
        const segmentId = `segment_${this.segmentIndex.toString().padStart(6, '0')}.webm`;
        const segment = {
            id: segmentId,
            data: blob,
            timestamp: Date.now(),
            duration: this.segmentDuration / 10000,
            index: this.segmentIndex
        };

        this.segments.push(segment);
        this.totalSizeBytes += blob.size;

        const segmentForDB = {
            id: segmentId,
            data: await this.blobToArrayBuffer(blob),
            timestamp: segment.timestamp,
            duration: segment.duration,
            index: segment.index,
            size: blob.size
        };

        await this.storeInIndexedDB('segments', segmentForDB);
        await this.sendSegmentToServer(segment);

        const tsSegmentId = segmentId.replace('.webm', '.ts');
        this.manifestContent += `#EXTINF:${segment.duration.toFixed(1)},\n${tsSegmentId}\n`;
        await this.updateManifestInDB();
        await this.sendManifestToServer();

        this.segmentIndex++;
        this.updateSegmentInfo();

        const sizeKB = (blob.size / 1024).toFixed(1);
        this.addLogEntry('Segment stocké dans IndexedDB : ' + segmentId + ' (' + sizeKB + ' KB)');
        this.addLogEntry('Segment envoyé au serveur : ' + segmentId);
        this.addLogEntry('Manifeste mis à jour et envoyé au serveur');
    }

    async sendSegmentToServer(segment) {
        try {
            const formData = new FormData();
            formData.append('file', segment.data, segment.id);
            formData.append('type', 'segment');

            const response = await fetch(this.serverUrl, {
                method: 'POST',
                body: formData
            });

            const responseData = await response.json();
            if (!response.ok) {
                throw new Error(`Erreur serveur : ${response.status} - ${responseData.error || 'Erreur inconnue'}`);
            }

            this.savedCount++;
            this.addLogEntry(`Segment envoyé au serveur : ${segment.id} (Réponse : ${responseData.success})`);

        } catch (error) {
            console.error('Error sending segment:', error);
            this.addLogEntry(`Échec de l'envoi du segment ${segment.id} : ${error.message}`);
        }
    }

    async sendManifestToServer() {
        try {
            let manifest = '#EXTM3U\n';
            manifest += '#EXT-X-VERSION:3\n';
            manifest += '#EXT-X-TARGETDURATION:2\n';
            manifest += '#EXT-X-MEDIA-SEQUENCE:0\n';

            for (let i = 0; i < this.segments.length; i++) {
                const tsSegmentId = this.segments[i].id.replace('.webm', '.ts');
                manifest += `#EXTINF:${this.segments[i].duration.toFixed(1)},\n`;
                manifest += tsSegmentId + '\n';
            }

            if (!this.isRecording) {
                manifest += '#EXT-X-ENDLIST\n';
            }

            const manifestBlob = new Blob([manifest], { type: 'application/vnd.apple.mpegurl' });
            const formData = new FormData();
            formData.append('file', manifestBlob, 'playlist.m3u8');
            formData.append('type', 'manifest');

            const response = await fetch(this.serverUrl, {
                method: 'POST',
                body: formData
            });

            const responseData = await response.json();
            if (!response.ok) {
                throw new Error(`Erreur serveur : ${response.status} - ${responseData.error || 'Erreur inconnue'}`);
            }

            this.addLogEntry(`Manifeste envoyé au serveur : playlist.m3u8 (Réponse : ${responseData.success})`);

        } catch (error) {
            console.error('Error sending manifest:', error);
            this.addLogEntry(`Échec de l'envoi du manifeste : ${error.message}`);
        }
    }

    async blobToArrayBuffer(blob) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result);
            reader.onerror = reject;
            reader.readAsArrayBuffer(blob);
        });
    }

    async updateManifestInDB() {
        const manifest = {
            id: 'current_manifest',
            content: this.manifestContent,
            timestamp: Date.now(),
            segmentCount: this.segments.length
        };
        await this.storeInIndexedDB('manifests', manifest);
    }

    async storeInIndexedDB(storeName, data) {
        return new Promise((resolve, reject) => {
            const transaction = this.db.transaction([storeName], 'readwrite');
            const store = transaction.objectStore(storeName);
            const request = store.put(data);
            request.onsuccess = () => resolve();
            request.onerror = () => reject(request.error);
        });
    }

    async endLive() {
        this.isRecording = false;

        if (this.mediaRecorder && this.mediaRecorder.state === 'recording') {
            this.mediaRecorder.stop();
        }

        if (this.stream) {
            this.stream.getTracks().forEach(track => track.stop());
        }

        clearInterval(this.segmentInterval);
        clearInterval(this.timeInterval);

        await this.sendManifestToServer();

        this.updateUI(false);
        this.addLogEntry('Enregistrement terminé. Total : ' + this.segments.length + ' segments envoyés au serveur');
        this.addLogEntry('Manifeste final envoyé au serveur avec #EXT-X-ENDLIST');
    }

    updateUI(isLive) {
        this.startButton.disabled = isLive;
        this.endButton.disabled = !isLive;

        if (isLive) {
            this.status.textContent = 'LIVE - Enregistrement & Envoi au serveur...';
        } else {
            if (this.segments.length > 0) {
                this.status.textContent = 'Enregistrement terminé - ' + this.segments.length + ' segments envoyés';
            } else {
                this.status.textContent = 'Prêt à diffuser';
            }
            this.videoPlayer.srcObject = null;
        }
    }

    updateRecordingTime() {
        if (this.startTime) {
            const elapsed = Math.floor((Date.now() - this.startTime) / 1000);
            const minutes = Math.floor(elapsed / 60).toString().padStart(2, '0');
            const seconds = (elapsed % 60).toString().padStart(2, '0');
            this.recordingTime.textContent = minutes + ':' + seconds;
        }
    }

    updateSegmentInfo() {
        this.segmentCount.textContent = this.segments.length;
        this.savedCountEl.textContent = this.savedCount;
        this.totalSizeEl.textContent = (this.totalSizeBytes / (1024 * 1024)).toFixed(2) + ' MB';
    }

    addLogEntry(message) {
        const timestamp = new Date().toLocaleTimeString();
        const logEntry = document.createElement('div');
        logEntry.className = 'log-entry';
        logEntry.textContent = '[' + timestamp + '] ' + message;
        this.saveLog.appendChild(logEntry);
        this.saveLog.scrollTop = this.saveLog.scrollHeight;

        while (this.saveLog.children.length > 50) {
            this.saveLog.removeChild(this.saveLog.firstChild);
        }
    }
}

document.addEventListener('DOMContentLoaded', () => {
    console.log('Initializing LiveStreamer...');
    new LiveStreamer();
});