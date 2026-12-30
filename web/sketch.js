const DEBUG = false;

const GameState = Object.freeze({
    ENTER_NAME: 0,
    WAITING_FOR_REMOTE_PLAYER: 1,
    PLAYING: 2,
    GAME_OVER: 3
});

let currentGameState = GameState.ENTER_NAME;
let video = null;
let maxBodyPoses = 10
let bodyPosePatternImg = [];
let maxBackgroundImages = 4;
let opponentBackgroundImg = [];
let currentOpponentBackgroundId = null;
let showCurrentOpponentBackground = false;
let topTabImg = null;
let trophyWinImg = null;
let trophyLostImg = null;
let currentBodyPoseId = null;
let showCurrentBodyPoseTemplate = false;
let winnerTrophyImg = null;
let showWinnerTrophy = false;
let initialPositionImg = null;
let showInitialPosition = false;
let gameStarted = false;
let textFontA = null;
let textFontB = null;
let textFontC = null;
let topPanelHeight = 0;
let websocket = null
let bodyPoseModel = null;
let localBodyPose = null;
let localBodyEdges = null;
let remoteBodyPose = null;
let isConnected = false;
let serverAddress = "localhost:8000"

let videoWidth = 1920;
let videoHeight = 1080;

let textToDrawTopCentered = null;
let textToDrawMiddleCenteredCountdown = null;
let textToDrawMiddleCentered = null;
let textToDrawTopLeftCentered = null;
let textToDrawTopRightCentered = null;

let localPlayerName = null;
let remotePlayerName = null;
let localPlayerWinsSequence = null
let remotePlayerWinsSequence = null

let enterNameInput = null;
let enterServerAddressInput = null;
let enterNameButton = null;
let fullscreenButton = null;

let audioContext = null;
let music = null;
let fail_fx = null;
let super_fx = null;
let applause_fx = null;

async function preload() {
  // Load the bodyPose model
  bodyPoseModel = ml5.bodyPose();

  // Load all body pose images
  for (let i = 0; i < maxBodyPoses; i++) {
    bodyPosePatternImg[i] = await loadImage(`images/${i}.png`);
  }

  // Load all opponent background images
  for (let i = 0; i < maxBackgroundImages; i++) {
    opponentBackgroundImg[i] = await loadImage(`images/bg${i}.jpg`);
  }

  // Load text fonts
  textFontA = await loadFont("fonts/LoveDays-2v7Oe.ttf");
  textFontB = await loadFont("fonts/Freedom-10eM.ttf");
  textFontC = await loadFont("fonts/DigivaTrialMedium-lxzqq.ttf");

  // Load other images
  topTabImg = await loadImage("images/top_tab.png");
  trophyWinImg = await loadImage("images/trophy_enabled.png");
  trophyLostImg = await loadImage("images/trophy_disabled.png");
  winnerTrophyImg = await loadImage("images/trophy_winner.png");
  initialPositionImg = await loadImage("images/initial_position.png");

  // Load fx and background music
  audioContext = new AudioContext();
  music = new Audio("audio/dbz.mp3");
  fail_fx = new Audio("audio/fail.mp3");
  super_fx = new Audio("audio/super.mp3");
  applause_fx = new Audio("audio/applause.mp3");
}

async function setup() {
  createCanvas(windowWidth, windowHeight);

  showEnterPlayerNameForm();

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

  frameRate(30);
}

function draw() {
    background(0);
    imageMode(CORNER);

    if (currentGameState == GameState.ENTER_NAME) {
        image(video, 0, 0, width, height);
        drawText("ENTER YOUR NAME", 60, "#FFFFFF", textFontA, CENTER, width / 2, height / 3);
    } else if (currentGameState == GameState.WAITING_FOR_REMOTE_PLAYER) {
        image(video, 0, 0, width, height);
        drawText("Waiting for remote player...", 80, "#FFFFFF", textFontA, CENTER, width / 2, height/2);
    } else if (currentGameState == GameState.GAME_OVER) {
        image(video, 0, 0, width, height);
        imageMode(CENTER);
        image(winnerTrophyImg, width / 2, height / 2, winnerTrophyImg.width * (height / winnerTrophyImg.height), height);
        drawText(textToDrawMiddleCentered, 80, "#FFFFFF", textFontA, CENTER, width / 2, height/2);
    } else if (currentGameState == GameState.PLAYING) {
        const videoCrop = getVideoCrop(videoWidth, videoHeight);
        const panelWidth = width / 2;
        const panelHeight = height;
        const topPanelHeight = height * 0.05;

        image(video, 0, 0, panelWidth, panelHeight, videoCrop.sx, videoCrop.sy, videoCrop.sw, videoCrop.sh);

        if (gameStarted && showInitialPosition) {
            drawCenteredImageAt(initialPositionImg, 0);
        }

        if (gameStarted && currentBodyPoseId != null && showCurrentBodyPoseTemplate) {
            tint(255, 127.5);
            drawBodyPosePatternById(currentBodyPoseId);
            noTint();
        }

        if (gameStarted && currentOpponentBackgroundId != null && showCurrentOpponentBackground) {
            drawOpponentBackgroundById(currentOpponentBackgroundId)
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

        imageMode(CENTER);
        image(topTabImg, panelWidth/2, topPanelHeight + (topPanelHeight/2) - 2, (topTabImg.width * topPanelHeight) / topTabImg.height, topPanelHeight);
        image(topTabImg, panelWidth + panelWidth/2, topPanelHeight + (topPanelHeight/2) - 2, (topTabImg.width * topPanelHeight) / topTabImg.height, topPanelHeight);

        fill('#3a86ff');
        noStroke();
        rect(0, 0, width, topPanelHeight);

        if (localPlayerName != null) {
            drawText(localPlayerName, topPanelHeight/1.2, "#FFFFFF", textFontB, CENTER, panelWidth/2, topPanelHeight + topPanelHeight/5)
        }

        if (remotePlayerName != null) {
            drawText(remotePlayerName, topPanelHeight/1.2, "#FFFFFF", textFontB, CENTER, panelWidth + panelWidth/2, topPanelHeight + topPanelHeight/5)
        }

        if (textToDrawTopCentered != null) {
            drawText(textToDrawTopCentered, 54, "#FFFFFF", textFontA, CENTER, width / 2, height/5);
        }

        if (textToDrawMiddleCentered != null) {
            drawText(textToDrawMiddleCentered, 100, "#FFFFFF", textFontA, CENTER, width / 2, height/2);
        }

        if (textToDrawMiddleCenteredCountdown != null) {
            drawText(textToDrawMiddleCenteredCountdown, 160, "#FFFFFF", textFontA, CENTER, width / 2, height/2);
        }

        if (textToDrawTopLeftCentered != null) {
            drawText(textToDrawTopLeftCentered, 60, "#FFFFFF", textFontA, CENTER, panelWidth / 2, height/8);
        }

        if (textToDrawTopRightCentered != null) {
            drawText(textToDrawTopRightCentered, 60, "#FFFFFF", textFontA, CENTER, width - panelWidth / 2, height/8);
        }

        drawPlayersWinsSequences(topPanelHeight, panelWidth)
    }
}

function showEnterPlayerNameForm() {
    enterNameInput = createInput(localPlayerName != null ? localPlayerName : "");
    enterNameInput.attribute("placeholder", "Enter your nickname");
    enterNameInput.size(450, 55);
    enterNameInput.style("font-family", "DigivaTrialMedium-lxzqq");
    enterNameInput.style("font-size", "24px");
    enterNameInput.style("text-align", "center");
    enterNameInput.style("border-radius", "15px");
    enterNameInput.style("border", "2px solid #3a86ff");
    enterNameInput.style("background-color", "#252538");
    enterNameInput.style("color", "#ffffff");
    enterNameInput.style("outline", "none");
    enterNameInput.style("padding", "5px 15px");
    enterNameInput.style("box-sizing", "border-box");
    enterNameInput.position(width / 2 - 450/2, height / 2 - 30);

    enterServerAddressInput = createInput(serverAddress != null ? serverAddress : "");
    enterServerAddressInput.attribute("placeholder", "Enter the server address");
    enterServerAddressInput.size(450, 55);
    enterServerAddressInput.style("font-family", "DigivaTrialMedium-lxzqq");
    enterServerAddressInput.style("font-size", "24px");
    enterServerAddressInput.style("text-align", "center");
    enterServerAddressInput.style("border-radius", "15px");
    enterServerAddressInput.style("border", "2px solid #3a86ff");
    enterServerAddressInput.style("background-color", "#252538");
    enterServerAddressInput.style("color", "#ffffff");
    enterServerAddressInput.style("outline", "none");
    enterServerAddressInput.style("padding", "5px 15px");
    enterServerAddressInput.style("box-sizing", "border-box");
    enterServerAddressInput.position(width / 2 - 450/2, height / 2 + 45);

    enterNameButton = createButton("PLAY!");
    enterNameButton.size(200, 50);
    enterNameButton.style("font-family", "LoveDays-2v7Oe");
    enterNameButton.style("font-size", "32px");
    enterNameButton.style("font-weight", "bold");
    enterNameButton.style("border-radius", "12px");
    enterNameButton.style("border", "none");
    enterNameButton.style("background-color", "#3a86ff");
    enterNameButton.style("color", "#ffffff");
    enterNameButton.style("cursor", "pointer");
    enterNameButton.position(width / 2 - 200/2, height / 2 + 130);
    enterNameButton.mousePressed(submitPlayerNameAndServerAddress);

    fullscreenButton = createButton("⛶ FULLSCREEN");
    fullscreenButton.position(width - 180, 20);
    fullscreenButton.size(160, 45);
    fullscreenButton.style("font-size", "18px");
    fullscreenButton.style("background-color", "#3a86ff");
    fullscreenButton.style("color", "#ffffff");
    fullscreenButton.style("border", "none");
    fullscreenButton.style("border-radius", "10px");
    fullscreenButton.style("cursor", "pointer");
    fullscreenButton.mousePressed(toggleFullscreen);

    enterNameInput.elt.addEventListener("keydown", (event) => {
        if (event.key === "Enter") {
            submitPlayerNameAndServerAddress();
        }
    });
}

function submitPlayerNameAndServerAddress() {
    const playerName = enterNameInput.value().trim();
    const serverHost = enterServerAddressInput.value().trim();

    if ((playerName.length === 0) || (serverHost.length === 0)) {
        return;
    }

    localPlayerName = playerName;
    serverAddress = serverHost;
    currentGameState = GameState.WAITING_FOR_REMOTE_PLAYER;

    // Open websocket connection
    room_id = "1234";
    websocket = new WebSocket(`ws://${serverAddress}/ws/${room_id}?username=${localPlayerName}`);
    initializeWebSocketListeners(websocket);

    enterNameInput.remove();
    enterServerAddressInput.remove();
    enterNameButton.remove();
    fullscreenButton.remove();

    enterNameInput = null;
    enterServerAddressInput = null;
    enterNameButton = null;
    fullscreenButton = null;
}

function toggleFullscreen() {
    if (!document.fullscreenElement) {
        document.documentElement.requestFullscreen();
    } else {
        document.exitFullscreen();
    }
}

function windowResized() {
    resizeCanvas(windowWidth, windowHeight);
    if ((enterNameInput != null) && (enterServerAddressInput != null) && (enterNameButton != null) && (fullscreenButton != null)) {
        enterNameInput.position(width / 2 - 450/2, height / 2 - 30);
        enterServerAddressInput.position(width / 2 - 450/2, height / 2 + 45);
        enterNameButton.position(width / 2 - 200/2, height / 2 + 130);
        fullscreenButton.position(width - 180, 20);
    }
}

function drawPlayersWinsSequences(topPanelHeight, panelWidth) {
    if (localPlayerWinsSequence == null || remotePlayerWinsSequence == null || !trophyLostImg || !trophyWinImg) {
        return;
    }

    const spacing = 8;
    const iconHeight = topPanelHeight * 0.75;
    const iconWidth = (trophyLostImg.width * iconHeight) / trophyLostImg.height;
    const y = (topPanelHeight - iconHeight) / 2;

    function drawSequence(sequence, panelX) {
        imageMode(CORNER);
        const sequenceWidth = sequence.length * iconWidth + Math.max(0, sequence.length - 1) * spacing;
        const xOffset = panelX + (panelWidth - sequenceWidth) / 2;

        for (let i = 0; i < sequence.length; i++) {
            const img = sequence[i] === 'W' ? trophyWinImg : trophyLostImg;
            image(img, xOffset + i * (iconWidth + spacing), y, iconWidth, iconHeight);
        }
    }

    drawSequence(localPlayerWinsSequence, 0);
    drawSequence(remotePlayerWinsSequence, panelWidth);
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

function resetGame() {
    music.pause();
    music.currentTime = 0;
    isConnected = false;
    currentGameState = GameState.ENTER_NAME;
    currentOpponentBackgroundId = null;
    showCurrentOpponentBackground = false;
    showInitialPosition = false;
    currentBodyPoseId = null;
    showCurrentBodyPoseTemplate = false;
    showWinnerTrophy = false;
    gameStarted = false;
    websocket = null
    localBodyPose = null;
    remoteBodyPose = null;

    textToDrawTopCentered = null;
    textToDrawMiddleCenteredCountdown = null;
    textToDrawMiddleCentered = null;
    textToDrawTopLeftCentered = null;
    textToDrawTopRightCentered = null;

    remotePlayerName = null;
    localPlayerWinsSequence = null
    remotePlayerWinsSequence = null

    showEnterPlayerNameForm();
}

function initializeWebSocketListeners(ws) {
  ws.addEventListener("open", () => {
    isConnected = true;
  });

  ws.addEventListener("close", (event) => {
    console.log("Close code:", event.code);
    console.log("Close reason:", event.reason);
    console.log("Was clean:", event.wasClean);
    resetGame();
  });

  ws.addEventListener("message", (e) => {
    serverMessage = JSON.parse(e.data);
    if (serverMessage.type == "server.pose.update") {
        remoteBodyPose = JSON.parse(e.data).payload;
    }

    if (serverMessage.type == "server.game.initial.countdown") {
        showCurrentBodyPoseTemplate = false;
        showInitialPosition = true;
        gameStarted = true;
        localPlayerWinsSequence = "";
        remotePlayerWinsSequence = "";
        textToDrawTopCentered = serverMessage.text;
        textToDrawMiddleCentered = "";
        textToDrawMiddleCenteredCountdown = serverMessage.count;
    } else if (serverMessage.type == "server.game.playing.pose") {
        currentBodyPoseId = serverMessage.pose_id;
        showCurrentBodyPoseTemplate = true;
        showInitialPosition = false;
        textToDrawTopCentered = serverMessage.text;
        textToDrawMiddleCentered = "";
        textToDrawMiddleCenteredCountdown = serverMessage.count;
        textToDrawTopLeftCentered = "Match "+serverMessage.pose_match.toFixed(1)+"%";
        textToDrawTopRightCentered = "Match "+serverMessage.pose_match_opponent.toFixed(1)+"%";
    } else if (serverMessage.type == "server.game.playing.pose.result") {
        showCurrentBodyPoseTemplate = false;
        showInitialPosition = false;
        currentBodyPoseId = serverMessage.pose_id;
        localPlayerWinsSequence = serverMessage.wins_sequence;
        remotePlayerWinsSequence = serverMessage.wins_sequence_opponent;
        audioContext.resume().then(() => {
            fx_sound = (localPlayerWinsSequence.endsWith('W') ? super_fx : fail_fx)
            fx_sound.currentTime = 0;
            fx_sound.play();
        });
        textToDrawTopCentered = "";
        textToDrawMiddleCenteredCountdown = "";
        textToDrawMiddleCentered = serverMessage.text;
        textToDrawTopLeftCentered = "Match "+serverMessage.pose_match.toFixed(1)+"%";
        textToDrawTopRightCentered = "Match "+serverMessage.pose_match_opponent.toFixed(1)+"%";
    } else if (serverMessage.type == "server.game.playing.rest") {
        currentOpponentBackgroundId = Math.floor(Math.random() * maxBackgroundImages);
        showCurrentBodyPoseTemplate = false;
        showInitialPosition = false;
        textToDrawTopCentered = "";
        textToDrawMiddleCenteredCountdown = "";
        textToDrawMiddleCentered = serverMessage.text;
    } else if (serverMessage.type == "server.game.opponent.username") {
        showCurrentBodyPoseTemplate = false;
        remotePlayerName = serverMessage.username_opponent;
        currentOpponentBackgroundId = Math.floor(Math.random() * maxBackgroundImages);
        showCurrentOpponentBackground = true;
        audioContext.resume().then(() => {
            music.currentTime = 0;
            music.play();
        });
        currentGameState = GameState.PLAYING;
    } else if (serverMessage.type == "server.game.over") {
        audioContext.resume().then(() => {
            applause_fx.currentTime = 0;
            applause_fx.play();
        });
        showCurrentBodyPoseTemplate = false;
        showInitialPosition = false;
        showWinnerTrophy = true;
        textToDrawMiddleCentered = serverMessage.text;
        currentGameState = GameState.GAME_OVER;
    }
  });

  ws.addEventListener("error", (e) => {
    console.log("ERROR");
  });
}

function drawCenteredImageAt(img, xOffset) {
    const panelWidth = width / 2;
    const panelHeight = height;

    // Escala per ajustar la imatge a l'alçada del panell
    const scale = panelHeight / img.height;

    // Amplada de la imatge després de l'escalat
    const scaledWidth = img.width * scale;

    // Amplada de la porció visible de la imatge
    const visibleWidth = panelWidth / scale;

    // Retall centrat horitzontalment
    const sx = (img.width - visibleWidth) / 2;

    image(
        img,
        xOffset, 0,
        panelWidth, panelHeight,
        sx, 0,
        visibleWidth, img.height
    );
}

function drawOpponentBackgroundById(bgId) {
    if (!opponentBackgroundImg[bgId] || bgId >= maxBackgroundImages) return;
    drawCenteredImageAt(opponentBackgroundImg[bgId], width / 2);
}

function drawBodyPosePatternById(bodyPoseId) {
    if (!bodyPosePatternImg[bodyPoseId] || bodyPoseId >= maxBodyPoses) return;
    drawCenteredImageAt(bodyPosePatternImg[bodyPoseId], 0);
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

            stroke(52, 132, 252);
            strokeWeight(10 * scaleX);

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

    // Delete unnecessary data to reduce network packet sizes
    delete localBodyPose.box;
    delete localBodyPose.confidence;
    delete localBodyPose.id;
    delete localBodyPose.left_ear;
    delete localBodyPose.right_ear;
    delete localBodyPose.left_eye;
    delete localBodyPose.right_eye;
    delete localBodyPose.nose;
  }
}
