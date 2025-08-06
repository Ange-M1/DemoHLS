<script type="text/javascript">
    var gk_isXlsx = false;
    var gk_xlsxFileLookup = {};
    var gk_fileData = {};

    function filledCell(cell) {
        return cell !== '' && cell != null;
    }

    function loadFileData(filename) {
        if (gk_isXlsx && gk_xlsxFileLookup[filename]) {
            try {
                var workbook = XLSX.read(gk_fileData[filename], {
                    type: 'base64'
                });
                var firstSheetName = workbook.SheetNames[0];
                var worksheet = workbook.Sheets[firstSheetName];

                // Convert sheet to JSON to filter blank rows
                var jsonData = XLSX.utils.sheet_to_json(worksheet, {
                    header: 1,
                    blankrows: false,
                    defval: ''
                });
                // Filter out blank rows (rows where all cells are empty, null, or undefined)
                var filteredData = jsonData.filter(row => row.some(filledCell));

                // Heuristic to find the header row by ignoring rows with fewer filled cells than the next row
                var headerRowIndex = filteredData.findIndex((row, index) =>
                    row.filter(filledCell).length >= filteredData[index + 1]?.filter(filledCell).length
                );
                // Fallback
                if (headerRowIndex === -1 || headerRowIndex > 25) {
                    headerRowIndex = 0;
                }

                // Convert filtered JSON back to CSV
                var csv = XLSX.utils.aoa_to_sheet(filteredData.slice(headerRowIndex)); // Create a new sheet from filtered array of arrays
                csv = XLSX.utils.sheet_to_csv(csv, {
                    header: 1
                });
                return csv;
            } catch (e) {
                console.error(e);
                return "";
            }
        }
        return gk_fileData[filename] || "";
    }
</script>
<!DOCTYPE html>
<html lang="fr">

<head>
    <meta charset="UTF-8">
    <title>Lecteur HLS</title>
    <style>
        body {
            font-family: Arial, sans-serif;
            margin: 20px;
        }

        #video {
            width: 640px;
            height: 360px;
            background: black;
        }

        #status {
            color: red;
        }
    </style>
</head>

<body>
    <h2>📺 Flux en direct</h2>
    <video id="video" controls autoplay width="640" height="360"></video>
    <div>Statut : <span id="status">Chargement du flux...</span></div>

    <script src="https://cdn.jsdelivr.net/npm/hls.js@latest"></script>
    <script>
        document.addEventListener('DOMContentLoaded', () => {
            const video = document.getElementById('video');
            const status = document.getElementById('status');
            const streamUrl = 'http://localhost/demo/LIVESTREAM/playlist.m3u8';

            function tryLoadStream(attempts = 0, maxAttempts = 10, delay = 2000) {
                if (Hls.isSupported()) {
                    const hls = new Hls();
                    hls.loadSource(streamUrl);
                    hls.attachMedia(video);
                    hls.on(Hls.Events.MANIFEST_PARSED, () => {
                        status.textContent = 'Flux en cours de lecture';
                        video.play().catch(e => {
                            console.error('Auto-play failed:', e);
                            status.textContent = 'Lecture automatique bloquée. Cliquez sur play.';
                        });
                    });
                    hls.on(Hls.Events.ERROR, (event, data) => {
                        console.error('HLS.js error:', data);
                        if (data.fatal) {
                            status.textContent = `Erreur fatale: ${data.type} - ${data.details}`;
                            if (attempts < maxAttempts) {
                                setTimeout(() => tryLoadStream(attempts + 1, maxAttempts, delay), delay);
                            } else {
                                status.textContent = 'Erreur : Impossible de charger le flux après plusieurs tentatives';
                            }
                        } else {
                            console.warn('Erreur non fatale:', data.details);
                        }
                    });
                } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
                    video.src = streamUrl;
                    video.play().catch(e => {
                        console.error('Auto-play failed:', e);
                        status.textContent = 'Lecture automatique bloquée. Cliquez sur play.';
                    });
                    video.addEventListener('error', () => {
                        console.error('Erreur de lecture native:', video.error);
                        status.textContent = `Erreur de lecture native: ${video.error.message}`;
                        if (attempts < maxAttempts) {
                            setTimeout(() => {
                                video.src = streamUrl;
                                video.load();
                                video.play().catch(() => {});
                            }, delay);
                        } else {
                            status.textContent = 'Erreur : Impossible de charger le flux après plusieurs tentatives';
                        }
                    });
                } else {
                    status.textContent = 'Votre navigateur ne prend pas en charge HLS.';
                }
            }

            tryLoadStream();
        });
    </script>
</body>

</html>