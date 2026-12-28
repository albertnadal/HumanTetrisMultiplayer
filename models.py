from pydantic import BaseModel
from enum import IntEnum
from typing import Literal

class GameState(IntEnum):
    INITIAL_COUNTDOWN = 0
    PLAYING_REST = 1
    PLAYING_BODY_POSE = 2
    CURRENT_LEVEL_FINISHED = 3
    GAME_OVER = 4

class RoomState(IntEnum):
    WAITING_FOR_PLAYERS = 0
    GAME_STARTED = 1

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

class ServerGameOpponentUsernameMessage(BaseModel):
    type: Literal["server.game.opponent.username"]
    username_opponent: str

class ServerGameInitialCountdownMessage(BaseModel):
    type: Literal["server.game.initial.countdown"]
    text: str
    count: int

class ServerGamePlayingBodyPoseMessage(BaseModel):
    type: Literal["server.game.playing.pose"]
    pose_id: int
    pose_match: float
    pose_match_opponent: float
    text: str
    count: int

class ServerGameBodyPoseResultMessage(BaseModel):
    type: Literal["server.game.playing.pose.result"]
    pose_id: int
    pose_match: float
    pose_match_opponent: float
    wins_sequence: str
    wins_sequence_opponent: str
    is_winner: bool
    text: str

class ServerGamePlayingRestMessage(BaseModel):
    type: Literal["server.game.playing.rest"]
    text: str

class ServerGameOverMessage(BaseModel):
    type: Literal["server.game.over"]
    is_draw: bool
    text: str
