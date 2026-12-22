// The live side of a conversation: the WebSocket to the engine, the turns as they build up,
// and the partner's voice.
import type { ConversationDetail, ConversationEvent } from "@accentforge/contracts";
import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { CONVERSATION } from "../../config";
import { useApi } from "../../lib/apiContext";
import { type ClipPlayer, base64ToBuffer } from "./clipPlayer";
import { reduceTurns, turnsFromDetail } from "./live";

/**
 * connecting: the socket is opening (or reopening after a drop).
 * ready: the user can speak or write.
 * busy: a turn was sent; the engine is transcribing, replying, correcting.
 * lost: the engine cannot be reached any more.
 */
export type LivePhase = "connecting" | "ready" | "busy" | "lost";

export interface LiveNotices {
  /** The last turn was refused (too short, no speech…) or the reply failed: say why. */
  turn: string | null;
  /** The partner's voice is not available: the reply is on screen only. */
  voice: string | null;
}

const NO_NOTICES: LiveNotices = { turn: null, voice: null };

function parseEvent(data: unknown): ConversationEvent | null {
  if (typeof data !== "string") return null;
  try {
    const parsed: unknown = JSON.parse(data);
    return typeof parsed === "object" && parsed !== null && "type" in parsed
      ? (parsed as ConversationEvent)
      : null;
  } catch {
    return null;
  }
}

export function useLiveConversation(initial: ConversationDetail, player: ClipPlayer, muted: boolean) {
  const api = useApi();
  const sessionId = initial.session_id;
  const [turns, dispatch] = useReducer(reduceTurns, initial, turnsFromDetail);
  const [phase, setPhase] = useState<LivePhase>("connecting");
  const [costUsd, setCostUsd] = useState(initial.cost_usd);
  const [spendWarning, setSpendWarning] = useState(false);
  const [notices, setNotices] = useState<LiveNotices>(NO_NOTICES);
  const [speaking, setSpeaking] = useState(false);
  /** Bumped to open a new socket after the connection was given up. */
  const [connection, setConnection] = useState(0);

  const socket = useRef<WebSocket | null>(null);
  /** A turn was sent and its end has not arrived yet. */
  const midTurn = useRef(false);
  const mutedNow = useRef(muted);
  useEffect(() => {
    mutedNow.current = muted;
    if (muted) player.stop();
  }, [muted, player]);

  useEffect(() => player.subscribe(setSpeaking), [player]);

  useEffect(() => {
    let closed = false;
    let retries = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const handle = (event: ConversationEvent) => {
      dispatch({ type: "event", event });
      switch (event.type) {
        case "ready":
          retries = 0;
          setPhase("ready");
          // The socket dropped in the middle of a turn: what the engine saved is the truth.
          if (midTurn.current) {
            midTurn.current = false;
            api
              .conversation(sessionId)
              .then((detail) => {
                if (closed) return;
                dispatch({ type: "reset", detail });
                setCostUsd(detail.cost_usd);
              })
              .catch(() => undefined);
          }
          break;
        case "reply_audio_chunk":
          if (!mutedNow.current) player.enqueue(base64ToBuffer(event.audio_b64));
          break;
        case "cost":
          setCostUsd(event.session_usd);
          setSpendWarning(event.spend_warning);
          break;
        case "error":
          setNotices((n) =>
            event.scope === "audio" ? { ...n, voice: event.message } : { ...n, turn: event.message },
          );
          break;
        case "turn_done":
          midTurn.current = false;
          setPhase("ready");
          break;
        default:
          break;
      }
    };

    const connect = () => {
      const ws = new WebSocket(api.conversationSocketUrl(sessionId));
      socket.current = ws;
      ws.onmessage = (message) => {
        const event = parseEvent(message.data);
        if (event) handle(event);
      };
      ws.onclose = () => {
        if (closed || socket.current !== ws) return;
        socket.current = null;
        if (retries >= CONVERSATION.maxReconnects) {
          setPhase("lost");
          return;
        }
        retries += 1;
        setPhase("connecting");
        timer = setTimeout(connect, CONVERSATION.reconnectMs);
      };
    };

    connect();
    return () => {
      closed = true;
      clearTimeout(timer);
      socket.current?.close();
      socket.current = null;
      player.stop();
    };
  }, [api, player, sessionId, connection]);

  const send = useCallback(
    (payload: Blob | string): boolean => {
      const ws = socket.current;
      if (!ws || ws.readyState !== WebSocket.OPEN) return false;
      setNotices(NO_NOTICES);
      setPhase("busy");
      midTurn.current = true;
      player.stop(); // the user takes the floor: the partner stops talking
      ws.send(typeof payload === "string" ? JSON.stringify({ type: "text", text: payload }) : payload);
      return true;
    },
    [player],
  );

  /** Reopens the socket after the connection was given up. */
  const reconnect = useCallback(() => {
    setPhase("connecting");
    setConnection((n) => n + 1);
  }, []);

  return {
    turns,
    phase,
    costUsd,
    spendWarning,
    notices,
    /** The partner's voice is playing. */
    speaking,
    /** Sends what the user said (a WAV recording) or typed. False when the socket is not open. */
    send,
    reconnect,
  };
}

export type LiveConversation = ReturnType<typeof useLiveConversation>;
