const DEBUG = false;

let video = null;
var websocket = null
let bodyPoseModel = null;
let localBodyPose = null;
let localBodyEdges = null;
let remoteBodyPose = null;
let isConnected = false;

let videoWidth = 1920;
let videoHeight = 1080;

function preload() {
  // Load the bodyPose model
  bodyPoseModel = ml5.bodyPose();
}

function setup() {
  createCanvas(windowWidth, windowHeight);

  // Create the video and hide it
  video = createCapture(VIDEO, { flipped: true });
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
    const crop = getVideoCrop();
    const panelWidth = width / 2;
    const panelHeight = height;

    image(
        video,
        0, 0,
        panelWidth, panelHeight,
        crop.sx, crop.sy,
        crop.sw, crop.sh
    );

    // Draw remote player body pose
    if (remoteBodyPose != null) {
        drawBodyPoseSkeletons(
            remoteBodyPose,
            remoteBodyPose.edges,
            panelWidth,
            crop
        );
    }

    // Draw local player body pose and send to server
    if (localBodyPose != null && localBodyEdges != null) {

        drawBodyPoseSkeletons(
            localBodyPose,
            localBodyEdges,
            0,
            crop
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
}

function windowResized() {
    resizeCanvas(windowWidth, windowHeight);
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
    remoteBodyPose = JSON.parse(e.data).payload;
  });

  ws.addEventListener("error", (e) => {
    console.log("ERROR");
  });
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
