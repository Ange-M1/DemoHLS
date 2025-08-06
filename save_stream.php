<?php
header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Methods: POST');
header('Access-Control-Allow-Headers: Content-Type');

$uploadDir = 'C:/wamp64/www/demo/LIVESTREAM/';
$ffmpegPath = 'C:/Users/DELL/Desktop/ffmpeg-7.1.1-full_build/bin/ffmpeg.exe';// Ajuste selon ton installation

if ($_SERVER['REQUEST_METHOD'] === 'POST' && isset($_FILES['file']) && isset($_POST['type'])) {
    $type = $_POST['type'];
    $file = $_FILES['file'];
    $filename = $file['name'];
    $tmpPath = $file['tmp_name'];

    if (!is_dir($uploadDir)) {
        mkdir($uploadDir, 0777, true);
    }

    if ($type === 'segment') {
        $webmFilename = preg_replace('/\.webm$/', '.webm', $filename);
        $webmPath = $uploadDir . $webmFilename;
        $tsPath = $uploadDir . preg_replace('/\.webm$/', '.ts', $filename);

        if (!move_uploaded_file($tmpPath, $webmPath)) {
            http_response_code(500);
            echo json_encode(['error' => 'Failed to move uploaded file']);
            exit;
        }

        $command = "\"$ffmpegPath\" -i \"$webmPath\" -c:v libx264 -preset ultrafast -c:a aac -b:v 2000k -b:a 128k -f mpegts \"$tsPath\" 2>&1";
        exec($command, $output, $returnCode);

        if ($returnCode === 0) {
            unlink($webmPath);
            http_response_code(200);
            echo json_encode(['success' => "Segment transcoded and saved: $filename"]);
        } else {
            http_response_code(500);
            echo json_encode(['error' => 'FFmpeg error: ' . implode("\n", $output)]);
        }
    } elseif ($type === 'manifest') {
        $manifestPath = $uploadDir . $filename;
        if (move_uploaded_file($tmpPath, $manifestPath)) {
            http_response_code(200);
            echo json_encode(['success' => "Manifest saved: $filename"]);
        } else {
            http_response_code(500);
            echo json_encode(['error' => 'Failed to save manifest']);
        }
    } else {
        http_response_code(400);
        echo json_encode(['error' => 'Invalid type']);
    }
} else {
    http_response_code(400);
    echo json_encode(['error' => 'No file uploaded or invalid request']);
}
