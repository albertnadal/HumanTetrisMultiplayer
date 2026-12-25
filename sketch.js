const DEBUG = false;

let video = null;
let maxBodyPoses = 10
let bodyPosePatternImg = [];
let currentBodyPoseId = null;
let gameStarted = false;
let textTTF = null;
var websocket = null
let bodyPoseModel = null;
let localBodyPose = null;
let localBodyEdges = null;
let remoteBodyPose = null;
let isConnected = false;

let videoWidth = 1920;
let videoHeight = 1080;

let textToDrawTopCentered = null;
let textToDrawMiddleCentered = null;
let textToDrawTopLeftCentered = null;
let textToDrawTopRightCentered = null;

async function preload() {
  // Load the bodyPose model
  bodyPoseModel = ml5.bodyPose();

  // Load all body pose images
  for (let i = 0; i < maxBodyPoses; i++) {
    bodyPosePatternImg[i] = await loadImage(`images/${i}.png`);
  }

  // Load text font
  textTTF = loadFont("fonts/LoveDays-2v7Oe.ttf");
}

async function setup() {
  createCanvas(windowWidth, windowHeight);

  // Create the video and hide it
  let constraints = {
    video: {
      mandatory: {
        minWidth: videoWidth,
        minHeight: videoHeight
      },
      optional: [{ maxFrameRate: 30 }]
    },
    audio: false
  };
  video = createCapture(constraints, { flipped: true });
  video.size(videoWidth, videoHeight);
  video.hide();

  // Start detecting local body poses in the webcam video
  bodyPoseModel.detectStart(video, gotLocalBodyPose);

  // Get the skeleton connection information
  localBodyEdges = bodyPoseModel.getSkeleton();

  // Open websocket connection
  room_id = "1234";
  username = "albert" + Math.floor(Math.random() * 1000);
  websocket = new WebSocket(`ws://localhost:8000/ws/${room_id}?username=${username}`);
  initializeWebSocketListeners(websocket);

  frameRate(30);
}

function draw() {
    background(0);
    const videoCrop = getVideoCrop(videoWidth, videoHeight);
    const panelWidth = width / 2;
    const panelHeight = height;

    image(
        video,
        0, 0,
        panelWidth, panelHeight,
        videoCrop.sx, videoCrop.sy,
        videoCrop.sw, videoCrop.sh
    );

    if (gameStarted && currentBodyPoseId != null) {
        tint(255, 127.5);
        drawBodyPosePatternById(currentBodyPoseId);
        noTint();
    }

    // Draw remote player body pose
    if (remoteBodyPose != null) {
        drawBodyPoseSkeletons(
            remoteBodyPose,
            remoteBodyPose.edges,
            panelWidth,
            videoCrop
        );
    }

    // Draw local player body pose and send to server
    if (localBodyPose != null && localBodyEdges != null) {

        drawBodyPoseSkeletons(
            localBodyPose,
            localBodyEdges,
            0,
            videoCrop
        );

        if (isConnected && websocket.readyState === WebSocket.OPEN) {
            const msg = {
                type: "client.pose.update",
                payload: {
                    ...localBodyPose,
                    edges: localBodyEdges
                }
            };

            websocket.send(JSON.stringify(msg));
        }
    }

    if (textToDrawTopCentered != null) {
        drawText(textToDrawTopCentered, 54, "#FFFFFF", textTTF, CENTER, width / 2, height/5);
    }

    if (textToDrawMiddleCentered != null) {
        drawText(textToDrawMiddleCentered, 160, "#FFFFFF", textTTF, CENTER, width / 2, height/2);
    }

    if (textToDrawTopLeftCentered != null) {
        drawText(textToDrawTopLeftCentered, 60, "#FFFFFF", textTTF, CENTER, panelWidth / 2, height/8);
    }

    if (textToDrawTopRightCentered != null) {
        drawText(textToDrawTopRightCentered, 60, "#FFFFFF", textTTF, CENTER, width - panelWidth / 2, height/8);
    }
}

function windowResized() {
    resizeCanvas(windowWidth, windowHeight);
}

function drawText(theText, size, colorHex, font, horAlign, horPosition, vertMargin) {
  textFont(font);
  textSize(size);
  fill(colorHex);
  textAlign(horAlign, BASELINE);
  drawingContext.shadowColor = 'rgba(0, 0, 0, 0.6)';
  drawingContext.shadowBlur = 5;
  drawingContext.shadowOffsetX = 2;
  drawingContext.shadowOffsetY = 2;
  text(theText, horPosition, vertMargin + size/2);
  drawingContext.shadowBlur = 0;
  drawingContext.shadowOffsetX = 0;
  drawingContext.shadowOffsetY = 0;
}

function getVideoCrop() {
    const panelWidth = width / 2;
    const panelHeight = height;

    const panelAspect = panelWidth / panelHeight;
    const videoAspect = videoWidth / videoHeight;

    let sx = 0;
    let sy = 0;
    let sw = videoWidth;
    let sh = videoHeight;

    if (videoAspect > panelAspect) {
        sw = videoHeight * panelAspect;
        sx = (videoWidth - sw) / 2;
    } else {
        sh = videoWidth / panelAspect;
        sy = (videoHeight - sh) / 2;
    }

    return { sx, sy, sw, sh };
}

function initializeWebSocketListeners(ws) {
  ws.addEventListener("open", () => {
    isConnected = true;
  });

  ws.addEventListener("close", () => {
    isConnected = false;
  });

  ws.addEventListener("message", (e) => {
    serverMessage = JSON.parse(e.data);
    if (serverMessage.type=="server.pose.update") {
        remoteBodyPose = JSON.parse(e.data).payload;
    }

    if (serverMessage.type == "server.game.initial.countdown") {
        gameStarted = true
        textToDrawTopCentered = serverMessage.text;
        textToDrawMiddleCentered = serverMessage.count;
    } else if (serverMessage.type == "server.game.playing.pose") {
        currentBodyPoseId = serverMessage.pose_id;
        textToDrawTopCentered = serverMessage.text;
        textToDrawMiddleCentered = serverMessage.count;
        textToDrawTopLeftCentered = "Match "+serverMessage.pose_match.toFixed(1)+"%";
        textToDrawTopRightCentered = "Match "+serverMessage.pose_match_opponent.toFixed(1)+"%";
    }
  });

  ws.addEventListener("error", (e) => {
    console.log("ERROR");
  });
}

function drawBodyPosePatternById(bodyPoseId) {
    if (!bodyPosePatternImg[bodyPoseId]) return;

    const panelWidth = width / 2;
    const panelHeight = height;

    // Escala per ajustar la imatge a l'alçada del panell
    const scale = panelHeight / bodyPosePatternImg[bodyPoseId].height;

    // Amplada de la imatge després de l'escalat
    const scaledWidth = bodyPosePatternImg[bodyPoseId].width * scale;

    // Amplada de la porció visible de la imatge
    const visibleWidth = panelWidth / scale;

    // Retall centrat horitzontalment
    const sx = (bodyPosePatternImg[bodyPoseId].width - visibleWidth) / 2;

    image(
        bodyPosePatternImg[bodyPoseId],
        0, 0,
        panelWidth, panelHeight,
        sx, 0,
        visibleWidth, bodyPosePatternImg[bodyPoseId].height
    );
}

function drawBodyPoseSkeletons(pose, edges, leftMargin, crop) {

    const panelWidth = width / 2;
    const panelHeight = height;

    const scaleX = panelWidth / crop.sw;
    const scaleY = panelHeight / crop.sh;

    function transformX(x) {
        return leftMargin + (crop.sx + crop.sw - x) * scaleX;
    }

    function transformY(y) {
        return (y - crop.sy) * scaleY;
    }

    // Draw skeleton edges
    for (let j = 0; j < edges.length; j++) {

        const pointA = pose.keypoints[edges[j][0]];
        const pointB = pose.keypoints[edges[j][1]];

        if (pointA.confidence > 0.1 && pointB.confidence > 0.1) {

            stroke(255, 0, 0);
            strokeWeight(2 * scaleX);

            line(
                transformX(pointA.x),
                transformY(pointA.y),
                transformX(pointB.x),
                transformY(pointB.y)
            );
        }
    }

    // Draw tracked landmark points
    for (let j = 0; j < pose.keypoints.length; j++) {

        const keypoint = pose.keypoints[j];

        if (keypoint.confidence > 0.1) {

            fill(0, 255, 0);
            noStroke();

            circle(
                transformX(keypoint.x),
                transformY(keypoint.y),
                10 * scaleX
            );
        }
    }
}

// Callback function for when bodyPose outputs data
function gotLocalBodyPose(results) {
  if (results.length > 0) {
    localBodyPose = results[0];
  }
}
