import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { useRoomSocket } from "../hooks/useRoomSocket";
import type { CurrentQuestion, RoomSnapshot, ServerEnvelope } from "../types/events";
import { tokenKey } from "../utils/identity";
import { readPlayerPack } from "../utils/playerPack";
import { GamePage } from "./GamePage";

vi.mock("../hooks/useRoomSocket");
vi.mock("../utils/playerPack");

let receive: (event: ServerEnvelope) => void;
const question: CurrentQuestion = {
  position: 1,
  question_count: 2,
  media_url: "/media/first.mp4",
  duration_ms: 15_000,
};

function showRoom(state: RoomSnapshot["room"]["state"], currentQuestion: CurrentQuestion, packHash?: string) {
  const code = "TEST23";
  sessionStorage.setItem(tokenKey("player", code), "test-token");
  const view = render(
    <MemoryRouter initialEntries={[`/room/${code}`]}>
      <Routes>
        <Route path="/room/:code" element={<GamePage role="player" />} />
      </Routes>
    </MemoryRouter>,
  );
  const snapshot: RoomSnapshot = {
    room: { id: "room", code, state, current_position: currentQuestion.position },
    pack: { title: "Тестовый пак", question_count: 2, player_pack_hash: packHash },
    players: [],
    scoreboard: [],
    current_question: currentQuestion,
  };
  act(() => receive({ type: "room_snapshot", server_time: new Date().toISOString(), payload: { ...snapshot } }));
  return view;
}

beforeEach(() => {
  vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
  vi.mocked(useRoomSocket).mockImplementation((_code, _role, _token, onEvent) => {
    receive = onEvent;
    return { status: "connected", serverOffsetMs: 0, send: () => true };
  });
});

afterEach(() => {
  cleanup();
  sessionStorage.clear();
  localStorage.clear();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

test("показывает время мема и время на ответ по очереди", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-08-14T10:00:00Z"));
  showRoom("QUESTION", {
    ...question,
    starts_at: "2026-08-14T10:00:01Z",
    ends_at: "2026-08-14T10:00:16Z",
    grace_seconds: 45,
  });

  await act(async () => vi.advanceTimersByTime(600));
  expect(screen.getByRole("timer")).toHaveTextContent("Мем · 15 с");
  await act(async () => vi.advanceTimersByTime(15_400));
  expect(screen.getByRole("timer")).toHaveTextContent("На ответ · 45 с");
  await act(async () => vi.advanceTimersByTime(3_000));
  expect(screen.getByRole("timer")).toHaveTextContent("На ответ · 42 с");
});

test("восстанавливает выбранную громкость при подстановке каждого локального видео", async () => {
  const hash = "pack-hash";
  localStorage.setItem("dobrokek.playerVolume", "0.35");
  vi.stubGlobal("URL", class extends URL {
    static createObjectURL = vi.fn().mockReturnValueOnce("blob:first").mockReturnValueOnce("blob:second");
    static revokeObjectURL = vi.fn();
  });
  vi.mocked(readPlayerPack).mockResolvedValue({
    hash,
    videos: [new Blob(["first"]), new Blob(["second"])],
  });
  const { container } = showRoom("PRELOADING", question, hash);
  const input = await screen.findByLabelText("Открыть ZIP-пак игрока");
  await act(async () => {
    fireEvent.change(input, { target: { files: [new File(["zip"], "test-player.zip")] } });
  });

  const firstVideo = container.querySelector<HTMLVideoElement>('video[src="blob:first"]');
  expect(firstVideo?.volume).toBe(0.35);
  fireEvent.change(screen.getByRole("slider", { name: "Громкость" }), { target: { value: "0.2" } });
  expect(firstVideo?.volume).toBe(0.2);
  act(() => receive({
    type: "question_preload",
    server_time: new Date().toISOString(),
    payload: { ...question, position: 2, media_url: "/media/second.mp4" },
  }));
  const nextVideo = container.querySelector<HTMLVideoElement>('video[src="blob:second"]');
  expect(nextVideo).not.toBe(firstVideo);
  expect(nextVideo?.volume).toBe(0.2);
  expect(nextVideo?.muted).toBe(false);
  expect(screen.getByRole("slider", { name: "Громкость" })).toHaveValue("0.2");
});
