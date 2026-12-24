import asyncio
from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from typing import Literal, List, Dict
from pydantic import BaseModel, Field, ValidationError
from enum import IntEnum

app = FastAPI()

class GameState(IntEnum):
    INITIAL_COUNTDOWN = 0
    NEXT_LEVEL_COUNTDOWN = 1
    PLAYING_BODY_POSE = 2
    CURRENT_LEVEL_FINISHED = 3
    GAME_OVER = 4

class RoomState(IntEnum):
    WAITING_FOR_PLAYERS = 0
    GAME_STARTED = 1

class Player:
    def __init__(self, username: str, websocket: WebSocket):
        self.username: str = username
        self.websocket: WebSocket = websocket
        self.body_pose: BodyPoseData | None = None

    async def waitUntilDisconnected(self):
        try:
            while True:
                await asyncio.sleep(0.5)

                if self.websocket.client_state.value == 3:
                    break

        except Exception as e:
            print(f"Error checking websocket: {e}")

        print(f"Player '{self.username}' disconnected.")

class Room:
    def __init__(self, name: str):
        self.name: str = name
        self.room_state: RoomState = RoomState.WAITING_FOR_PLAYERS
        self.game_state: GameState = GameState.INITIAL_COUNTDOWN
        self.current_pose_id = 0
        self.is_full: bool = False
        self.player_a: Player | None = None
        self.player_b: Player | None = None
        self.player_a_task: asyncio.Task[None]
        self.player_b_task: asyncio.Task[None]
        self.game_loop_task: asyncio.Task[None]

    async def gameLoop(self):
        loop = asyncio.get_running_loop()

        while self.room_state == RoomState.GAME_STARTED:
            start_time = loop.time()

            # Initial countdown
            if self.game_state == GameState.INITIAL_COUNTDOWN:
                for count in range(10, -1, -1):
                    server_message = ServerGameInitialCountdownMessage(
                        type="server.game.initial.countdown",
                        text="{ Jugadors, poseu-vos a la vostra posició! }",
                        count=count
                    )
                    await self.player_a.websocket.send_text(server_message.model_dump_json())
                    await self.player_b.websocket.send_text(server_message.model_dump_json())
                    await asyncio.sleep(1)
                self.game_state = GameState.PLAYING_BODY_POSE
            elif self.game_state == GameState.PLAYING_BODY_POSE:
                textList = ["Let's go!", "Hurry up!", "Stay steady!", "[ You've got it! ]", "{ Done! }"]
                textIndex = 0

                for count in range(8, -1, -1):
                    server_message = ServerGamePlayingBodyPoseMessage(
                        type="server.game.playing.pose",
                        pose_id=self.current_pose_id,
                        text=textList[int(textIndex/2)] if int(textIndex/2) < len(textList) else "",
                        count=count
                    )
                    textIndex += 1
                    await self.player_a.websocket.send_text(server_message.model_dump_json())
                    await self.player_b.websocket.send_text(server_message.model_dump_json())
                    await asyncio.sleep(1)
                await asyncio.sleep(1)
                self.current_pose_id += 1

            elapsed_time = loop.time() - start_time
            await asyncio.sleep(max(0, 0.033 - elapsed_time)) # Ensure max 30 ticks per second

    async def broadcastPlayersBodyPoses(self):
        loop = asyncio.get_running_loop()
        server_message: ServerPoseUpdateMessage

        while self.room_state == RoomState.GAME_STARTED:
            start_time = loop.time()

            if self.player_b.body_pose is not None:
                try:
                    # Send the body position of player B to player A
                    server_message = ServerPoseUpdateMessage(
                        type="server.pose.update",
                        payload=self.player_b.body_pose
                    )
                    await self.player_a.websocket.send_text(server_message.model_dump_json())
                except WebSocketDisconnect:
                    print(f"Player '{self.player_a.username}' has been disconnected.")

            if self.player_a.body_pose is not None:
                try:
                    # Send the body position of player A to player B
                    server_message = ServerPoseUpdateMessage(
                        type="server.pose.update",
                        payload=self.player_a.body_pose
                    )
                    await self.player_b.websocket.send_text(server_message.model_dump_json())
                except WebSocketDisconnect:
                    print(f"Player '{self.player_b.username}' has been disconnected.")

            elapsed_time = loop.time() - start_time
            await asyncio.sleep(max(0, 0.033 - elapsed_time)) # Ensure 30 FPS

    async def startGame(self):
        print("STARTING GAME")
        self.room_state = RoomState.GAME_STARTED
        self.game_state = GameState.INITIAL_COUNTDOWN

        assert self.player_a is not None
        assert self.player_b is not None

        self.player_a_task = asyncio.create_task(self.handleIncomingPlayerMessages(self.player_a))
        self.player_b_task = asyncio.create_task(self.handleIncomingPlayerMessages(self.player_b))
        self.game_loop_task = asyncio.create_task(self.gameLoop())
        self.game_loop_task = asyncio.create_task(self.broadcastPlayersBodyPoses())

    async def handleIncomingPlayerMessages(self, player: Player):
        try:
            while True:
                data: str = await player.websocket.receive_text()

                try:
                    client_message: ClientPoseUpdateMessage = ClientPoseUpdateMessage.model_validate_json(data)
                    player.body_pose: BodyPoseData = client_message.payload
                except ValidationError as e:
                    print("Received an invalid message: ")
                    print(e)
        except WebSocketDisconnect:
            print(f"Player '{player.username}' has been disconnected.")

    async def addPlayer(self, username: str, websocket: WebSocket) -> Player | None:
        player: Player | None = None

        if self.room_state == RoomState.GAME_STARTED:
            await websocket.close(code=1008, reason="Game already started.")
            return None

        if self.player_a is None:
            player = self.player_a = Player(username, websocket)
            print(f"Player A '{username}' joined room '{self.name}'.")

        elif self.player_b is None:
            player = self.player_b = Player(username, websocket)
            print(f"Player B '{username}' joined room '{self.name}'.")

        else:
            await websocket.close(code=1008, reason="Room is full.")
            return None

        if self.player_a is not None and self.player_b is not None:
            self.is_full = True
            await self.startGame()

        return player

class Point(BaseModel):
    x: float
    y: float

class Keypoint(Point):
    name: str
    confidence: float

class BodyPoseData(BaseModel):
    keypoints: list[Keypoint]

    nose: Point
    left_eye: Point
    right_eye: Point
    left_ear: Point
    right_ear: Point

    left_shoulder: Point
    right_shoulder: Point
    left_elbow: Point
    right_elbow: Point
    left_wrist: Point
    right_wrist: Point

    left_hip: Point
    right_hip: Point
    left_knee: Point
    right_knee: Point
    left_ankle: Point
    right_ankle: Point

    edges: list[tuple[int, int]]

class ClientPoseUpdateMessage(BaseModel):
    type: Literal["client.pose.update"]
    payload: BodyPoseData

class ServerPoseUpdateMessage(BaseModel):
    type: Literal["server.pose.update"]
    payload: BodyPoseData

class ServerGameInitialCountdownMessage(BaseModel):
    type: Literal["server.game.initial.countdown"]
    text: str
    count: int

class ServerGamePlayingBodyPoseMessage(BaseModel):
    type: Literal["server.game.playing.pose"]
    pose_id: int
    text: str
    count: int

def get_room(room_id: str) -> Room | None:
    return rooms.get(room_id)

rooms: Dict[str, Room] = {}
rooms["1234"] = Room("Gaming room")

@app.websocket("/ws/{room_id}")
async def join_room(websocket: WebSocket, room_id: str, username: str):
    room: Room | None = get_room(room_id)

    print(f"Player '{username}' is attempting to join the room with id '{room_id}'.\n")
    if room is None:
        await websocket.close(code=1008, reason="Room does not exist.")
        return

    if room.is_full:
        await websocket.close(code=1008, reason="Room is full.")
        return

    await websocket.accept()

    player: Player | None = await room.addPlayer(username, websocket)

    if player is None:
        return

    await player.waitUntilDisconnected()
