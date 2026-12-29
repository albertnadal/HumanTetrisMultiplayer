import asyncio
import math
import statistics
from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.websockets import WebSocketState
from typing import List, Dict
from pydantic import Field, ValidationError
from poses import body_poses
from models import GameState, RoomState, BodyPoseData, ClientPoseUpdateMessage, ServerPoseUpdateMessage, ServerGameOpponentUsernameMessage, ServerGameInitialCountdownMessage, ServerGamePlayingBodyPoseMessage, ServerGameBodyPoseResultMessage, ServerGamePlayingRestMessage, ServerGameOverMessage

INITIAL_COUNTDOWN_DURATION = 15
ROUND_DURATION = 8
ROUND_BREAK_DURATION = 2
ROUND_RESULT_DURATION = 4
CONGRATULATIONS_DURATION = 8

app = FastAPI()

class Player:
    def __init__(self, username: str, websocket: WebSocket):
        self.username: str = username
        self.websocket: WebSocket = websocket
        self.body_pose: BodyPoseData | None = None
        self.wins_sequence: str | None = None
        self.wins_sequence_opponent: str | None = None
        self.last_pose_match: float | None = None
        self.last_pose_match_opponent: float | None = None

    async def waitUntilDisconnected(self):
        try:
            while True:
                await asyncio.sleep(0.5)

                if (self.websocket.client_state != WebSocketState.CONNECTED) or (self.websocket.application_state != WebSocketState.CONNECTED) :
                    break

        except Exception as e:
            print(f"Error checking websocket: {e}")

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
        self.broadcast_players_poses_task: asyncio.Task[None]

    async def gameLoop(self):
        loop = asyncio.get_running_loop()

        while self.room_state == RoomState.GAME_STARTED:
            start_time = loop.time()

            if self.game_state == GameState.INITIAL_COUNTDOWN:
                # Initial countdown
                for count in range(INITIAL_COUNTDOWN_DURATION, -1, -1):
                    server_message = ServerGameInitialCountdownMessage(
                        type="server.game.initial.countdown",
                        text="( Players, get into your positions! )",
                        count=count
                    )
                    await self.player_a.websocket.send_text(server_message.model_dump_json())
                    await self.player_b.websocket.send_text(server_message.model_dump_json())
                    await asyncio.sleep(1)
                self.game_state = GameState.PLAYING_REST
            elif self.game_state == GameState.PLAYING_BODY_POSE:
                # Players are playing the current round
                textList = [f"", "", "", "", "{ Done! }"]
                textIndex = 0
                messages_per_second = 4
                self.player_a.last_pose_match = 0.0
                self.player_a.last_pose_match_opponent = 0.0
                self.player_b.last_pose_match = 0.0
                self.player_b.last_pose_match_opponent = 0.0

                for count in range(ROUND_DURATION, -1, -1):
                    for _ in range(messages_per_second):
                        server_message = ServerGamePlayingBodyPoseMessage(
                            type="server.game.playing.pose",
                            pose_id=self.current_pose_id,
                            pose_match=0.0,
                            pose_match_opponent=0.0,
                            text=textList[int(textIndex/2)] if int(textIndex/2) < len(textList) else "",
                            count=count
                        )
                        self.player_a.last_pose_match = calculate_pose_match(self.player_a.body_pose, self.current_pose_id)
                        self.player_b.last_pose_match = calculate_pose_match(self.player_b.body_pose, self.current_pose_id)

                        server_message.pose_match = self.player_a.last_pose_match
                        server_message.pose_match_opponent = self.player_b.last_pose_match
                        await self.player_a.websocket.send_text(server_message.model_dump_json())

                        server_message.pose_match = self.player_b.last_pose_match
                        server_message.pose_match_opponent = self.player_a.last_pose_match
                        await self.player_b.websocket.send_text(server_message.model_dump_json())

                        await asyncio.sleep(1.0/messages_per_second)
                    textIndex += 1

                if self.player_a.last_pose_match >= self.player_b.last_pose_match:
                    self.player_a.wins_sequence += "W"
                    self.player_b.wins_sequence += "L"
                else:
                    self.player_a.wins_sequence += "L"
                    self.player_b.wins_sequence += "W"

                self.player_a.wins_sequence_opponent = self.player_b.wins_sequence
                self.player_b.wins_sequence_opponent = self.player_a.wins_sequence

                for player in [self.player_a, self.player_b]:
                    is_winner: bool = (player.wins_sequence[-1] == 'W')
                    server_message = ServerGameBodyPoseResultMessage(
                        type="server.game.playing.pose.result",
                        pose_id=self.current_pose_id,
                        pose_match=player.last_pose_match,
                        pose_match_opponent=player.last_pose_match_opponent,
                        wins_sequence=player.wins_sequence,
                        wins_sequence_opponent=player.wins_sequence_opponent,
                        is_winner=is_winner,
                        text="[ You WIN this round! ]" if is_winner else "[ You LOSE this round! ]"
                    )
                    await player.websocket.send_text(server_message.model_dump_json())

                await asyncio.sleep(ROUND_RESULT_DURATION)
                self.current_pose_id += 1

                if (self.current_pose_id >= len(body_poses)):
                    self.game_state = GameState.GAME_OVER
                else:
                    self.game_state = GameState.PLAYING_REST

            elif self.game_state == GameState.PLAYING_REST:

                for player in [self.player_a, self.player_b]:
                    server_message = ServerGamePlayingRestMessage(
                        type="server.game.playing.rest",
                        text=f"Get ready for Round {self.current_pose_id+1}!"
                    )
                    await player.websocket.send_text(server_message.model_dump_json())
                await asyncio.sleep(ROUND_BREAK_DURATION)
                self.game_state = GameState.PLAYING_BODY_POSE

            elif self.game_state == GameState.GAME_OVER:
                player_a_total_wins: int = self.player_a.wins_sequence.count('W')
                player_b_total_wins: int = self.player_b.wins_sequence.count('W')

                is_draw = False
                if player_a_total_wins > player_b_total_wins:
                    text_msg = f"Congratulations {self.player_a.username}!\nYou’ve won the tournament!"
                elif player_b_total_wins > player_a_total_wins:
                    text_msg = f"Congratulations {self.player_b.username}!\nYou’ve won the tournament!"
                else:
                    text_msg = "You’ve drawn!\nCongratulations to both of you!"
                    is_draw = True

                for player in [self.player_a, self.player_b]:
                    server_message = ServerGameOverMessage(
                        type="server.game.over",
                        is_draw=is_draw,
                        text=text_msg
                    )
                    await player.websocket.send_text(server_message.model_dump_json())
                await asyncio.sleep(CONGRATULATIONS_DURATION)

                # Disconnect websockets and clean room
                await self.disconnectPlayersAndResetRoom("Game over")
                print("Game over.")
                return # Finish the game loop task by itself

            elapsed_time = loop.time() - start_time
            await asyncio.sleep(max(0, 0.033 - elapsed_time)) # Ensure max 30 ticks per second

    async def disconnectPlayersAndResetRoom(self, reason: str):
        for player in [self.player_a, self.player_b]:
            if player.websocket.client_state == WebSocketState.CONNECTED:
                print(f"Player '{player.username}' is leaving the room '{self.name}'. Reason: {reason}.")
                await player.websocket.close(code=1001, reason=reason)
        await self.reset()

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
                    await self.disconnectPlayersAndResetRoom("Forced disconnection by the server")
                    return
                except asyncio.CancelledError:
                    raise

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
                    await self.disconnectPlayersAndResetRoom("Forced disconnection by the server")
                    return
                except asyncio.CancelledError:
                    raise

            elapsed_time = loop.time() - start_time
            await asyncio.sleep(max(0, 0.033 - elapsed_time)) # Ensure 30 FPS

    async def startGame(self):
        print("New game started")

        assert self.player_a is not None
        assert self.player_b is not None

        # Notify opponent username to players
        server_message = ServerGameOpponentUsernameMessage(
            type="server.game.opponent.username",
            username_opponent=self.player_b.username
        )
        await self.player_a.websocket.send_text(server_message.model_dump_json())
        server_message.username_opponent=self.player_a.username
        await self.player_b.websocket.send_text(server_message.model_dump_json())

        self.room_state = RoomState.GAME_STARTED
        self.game_state = GameState.INITIAL_COUNTDOWN

        self.player_a.wins_sequence = ""
        self.player_a.wins_sequence_opponent = ""
        self.player_b.wins_sequence = ""
        self.player_b.wins_sequence_opponent = ""

        self.player_a_task = asyncio.create_task(self.handleIncomingPlayerMessages(self.player_a))
        self.player_b_task = asyncio.create_task(self.handleIncomingPlayerMessages(self.player_b))
        self.game_loop_task = asyncio.create_task(self.gameLoop())
        self.broadcast_players_poses_task = asyncio.create_task(self.broadcastPlayersBodyPoses())

    async def handleIncomingPlayerMessages(self, player: Player):
        try:
            while self.room_state == RoomState.GAME_STARTED:
                data: str = await player.websocket.receive_text()

                try:
                    client_message: ClientPoseUpdateMessage = ClientPoseUpdateMessage.model_validate_json(data)
                    player.body_pose: BodyPoseData = client_message.payload

                    #angle = calculate_angle(player.body_pose.left_hip, player.body_pose.right_hip)
                    #print(f"left_hip right_hip ANGLE:{angle}")
                except ValidationError as e:
                    print("Received an invalid message: ")
                    print(e)
        except WebSocketDisconnect:
            print(f"Player '{player.username}' has been disconnected.")
            await self.disconnectPlayersAndResetRoom("Forced disconnection by the server")
            return
        except asyncio.CancelledError:
            raise

    async def reset(self):
        # Stop all running tasks except the task thas has invoked the reset
        current_task = asyncio.current_task()

        tasks = [
            self.player_a_task,
            self.player_b_task,
            self.game_loop_task,
            self.broadcast_players_poses_task
        ]

        tasks_to_cancel = [
            task for task in tasks
            if task is not None
            and task is not current_task
            and not task.done()
        ]

        for task in tasks_to_cancel:
            task.cancel()

        await asyncio.gather(*tasks_to_cancel, return_exceptions=True)

        self.player_a_task = None
        self.player_b_task = None
        self.game_loop_task = None
        self.broadcast_players_poses_task = None

        # Reset variables with default values
        self.room_state: RoomState = RoomState.WAITING_FOR_PLAYERS
        self.game_state: GameState = GameState.INITIAL_COUNTDOWN
        self.current_pose_id = 0
        self.is_full = False
        self.player_a = None
        self.player_b = None

    async def addPlayer(self, username: str, websocket: WebSocket) -> Player | None:
        player: Player | None = None

        if self.room_state == RoomState.GAME_STARTED:
            await websocket.close(code=1008, reason="Game already started.")
            return None

        if self.player_a is None:
            player = self.player_a = Player(username, websocket)
            print(f"Player '{username}' joined room '{self.name}'.")
        elif self.player_b is None:
            player = self.player_b = Player(username, websocket)
            print(f"Player '{username}' joined room '{self.name}'.")
        else:
            await websocket.close(code=1008, reason="Room is full.")
            return None

        if self.player_a is not None and self.player_b is not None:
            self.is_full = True
            await self.startGame()

        return player

def calculate_angle(p1: Point, p2: Point) -> float:
    dx = p2.x - p1.x
    dy = p2.y - p1.y
    return abs(math.degrees(math.atan2(dy, dx)))

def angle_similarity(angle1: float, angle2: float) -> float:
    diff = abs((angle1 - angle2 + 180) % 360 - 180)
    similarity = (1.0 - diff / 180.0) * 100.0
    return similarity

def calculate_pose_match(body_pose: BodyPoseData | None, pose_id: int) -> float:
    if str(pose_id) not in body_poses:
        return 0.0

    matches: List[float] = []

    #print("- - - - - - - - - - - -")
    for body_constraint in body_poses[str(pose_id)]:
        point_a: Point | None = getattr(body_pose, body_constraint["a"], None)
        point_b: Point | None = getattr(body_pose, body_constraint["b"], None)
        expected_angle: float | None = body_constraint["angle"] if "angle" in body_constraint else None
        if point_a is None or point_b is None or expected_angle is None:
            return 0.0

        angle: float = calculate_angle(point_a, point_b)
        #print(f" ({body_constraint["a"]})({body_constraint["b"]})(exp:{expected_angle})(ang:{angle})(%:{angle_similarity(angle, expected_angle)})")
        matches.append(angle_similarity(angle, expected_angle))
    #print(f" (MATCH:{statistics.mean(matches)})")
    return statistics.mean(matches)

def get_room(room_id: str) -> Room | None:
    return rooms.get(room_id)

rooms: Dict[str, Room] = {}
rooms["1234"] = Room("Gaming room")

@app.websocket("/ws/{room_id}")
async def join_room(websocket: WebSocket, room_id: str, username: str):
    room: Room | None = get_room(room_id)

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
