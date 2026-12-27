// Hermes Agent 1.1.1의 apps/shared/src/json-rpc-gateway.ts를 고치지 않고 묶은 것. MIT(LICENSE). 만든 법은 README.md
"use strict";
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// apps/shared/src/_athena.ts
var athena_exports = {};
__export(athena_exports, {
  JsonRpcGatewayClient: () => JsonRpcGatewayClient
});
module.exports = __toCommonJS(athena_exports);

// apps/shared/src/gateway-failure.ts
var GatewayTransportError = class extends Error {
  kind;
  constructor(kind, message) {
    super(message);
    this.kind = kind;
  }
};
var requestTimedOutText = (seconds, method) => `request timed out after ${seconds}s: ${method}`;

// apps/shared/src/gateway-liveness-policy.ts
var LIVENESS_PROBE_TIMEOUT_MS = 5e3;
var LIVENESS_PROBE_METHOD = "gateway.ping";
function probeGatewayLiveness(gateway) {
  return gateway.request(LIVENESS_PROBE_METHOD, {}, LIVENESS_PROBE_TIMEOUT_MS);
}
var LIVENESS_PROBE_FAILURE_STREAK = 2;
var LIVENESS_REPROBE_DELAY_MS = 3e3;
function decideLivenessForceClose(input) {
  const workingSessionCount = Math.max(0, Math.floor(input.workingSessionCount));
  const consecutiveFailures = Math.max(1, Math.floor(input.consecutiveFailures));
  if (workingSessionCount > 0 && consecutiveFailures < LIVENESS_PROBE_FAILURE_STREAK) {
    return { close: false, reason: "in-flight-work-deferred" };
  }
  return workingSessionCount > 0 ? { close: true, reason: "failure-streak-exhausted" } : { close: true, reason: "no-in-flight-work" };
}

// apps/shared/src/user-device.ts
var DEVICE_NOT_THIS = 4404;

// apps/shared/src/json-rpc-channel.ts
var isServerRequestFrame = (frame) => typeof frame.id === "string" && typeof frame.method === "string" && frame.method !== "event";
var JsonRpcGatewayError = class extends Error {
  code;
  data;
  constructor(message, options) {
    super(message);
    this.name = "JsonRpcGatewayError";
    this.code = options?.code;
    this.data = options?.data;
  }
};
var JSON_RPC_METHOD_NOT_FOUND = -32601;
var JSON_RPC_INTERNAL_ERROR = -32603;
var JSON_RPC_SESSION_NOT_SHOWN = 4404;
function jsonRpcErrorFromFrame(raw, fallbackMessage = "Hermes RPC failed") {
  const err = raw && typeof raw === "object" ? raw : {};
  return new JsonRpcGatewayError(typeof err.message === "string" && err.message ? err.message : fallbackMessage, {
    code: typeof err.code === "number" ? err.code : void 0,
    data: err.data
  });
}
var DEFAULT_REQUEST_TIMEOUT_MS = 12e4;
var DEFAULT_HEARTBEAT_INTERVAL_MS = 15e3;
var DEFAULT_HEARTBEAT_DEADLINE_MS = 45e3;
var MAX_OUTSTANDING_PINGS = 8;
var LATE_TICK_INTERVALS = 1.5;
var wireDecoder = new TextDecoder();
function wireFrameText(raw) {
  if (typeof raw === "string") {
    return raw;
  }
  if (raw instanceof ArrayBuffer || ArrayBuffer.isView(raw)) {
    return wireDecoder.decode(raw);
  }
  return null;
}
var unrefTimer = (timer) => {
  ;
  timer?.unref?.();
};
var JsonRpcRequestChannel = class {
  nextId = 0;
  pending = /* @__PURE__ */ new Map();
  transport = null;
  heartbeatTimer = null;
  heartbeatSequence = 0;
  outstandingPings = /* @__PURE__ */ new Set();
  lastLivenessAt = 0;
  /** Stall probe: id of the probe request currently in flight, or null when idle (never two at once). */
  activeStallProbe = null;
  /** Stall probe: monotonic id sequence for active probe requests. */
  stallProbeSeq = 0;
  /** Stall probe: silence-episode token bumped whenever inbound liveness or heartbeat teardown ends an episode. */
  stallProbeEpisode = 0;
  /** Stall probe: the CURRENT silence episode already started a probe cycle. */
  stallProbeEpisodeProbed = false;
  /** Stall probe: consecutive unanswered failures within the current episode. */
  stallProbeFailures = 0;
  /** Stall probe: bounded deferred re-probe armed after a failure while work is in flight. */
  stallProbeTimer = null;
  /** The bound generation's backend counts `decline` as one client abstaining (see `ServerRequest.decline`). */
  backendCountsDeclines = false;
  backendReplySurface = false;
  /** The bound generation's canonical owner admits `clarify_batch` on `prompt.submit` (`client.capabilities`). */
  backendClarifyBatch = false;
  /** The generation the client label was announced on: once per connection, not per `gateway.ready`. */
  announcedTo = null;
  /** The bound generation's backend keeps `client.activity` reports (`client.capabilities`). */
  backendClientActivity = false;
  /** The bound generation's backend keeps a connection-level presence record (`client_activity_connection`). */
  backendClientActivityConnection = false;
  /** The bound generation's backend supports cursor-paged project trees/sessions (`client.capabilities`). */
  backendProjectSessionsPaging = false;
  /** The bound generation's backend accepts a user device declaration (`client.capabilities` `device_bridge`). */
  backendDeviceBridge = false;
  /** ...and reads its per-agent `off_profiles` (`device_bridge_profiles`); an older one refuses the key. */
  backendDeviceProfiles = false;
  backendDeviceConnections = false;
  backendDeviceAllowlist = false;
  /** The generation a device is declared on (null: none, or withdrawn). */
  deviceDeclaredTo = null;
  /** Declarations go out in order, so a quick Off → On never lands as On → Off. */
  deviceDeclarations = Promise.resolve();
  /** Settles once the bound generation's `client.capabilities` handshake completes (never rejects). */
  capabilitiesReady = null;
  requestHandlers = [];
  options;
  constructor(options = {}) {
    this.options = {
      clientIdentity: options.clientIdentity ?? (() => null),
      replySurface: options.replySurface ?? null,
      createRequestId: options.createRequestId ?? ((nextId) => `${options.requestIdPrefix ?? "r"}${nextId}`),
      desktopLocal: options.desktopLocal ?? (() => false),
      heartbeatDeadlineMs: options.heartbeatDeadlineMs ?? DEFAULT_HEARTBEAT_DEADLINE_MS,
      heartbeatIntervalMs: options.heartbeatIntervalMs ?? DEFAULT_HEARTBEAT_INTERVAL_MS,
      heartbeatLiveness: options.heartbeatLiveness ?? "response",
      helloHandshake: options.helloHandshake,
      onCapabilitiesChange: options.onCapabilitiesChange,
      onEvent: options.onEvent,
      onHeartbeatFailure: options.onHeartbeatFailure,
      onRequestHandlerError: options.onRequestHandlerError,
      onUncorrelatedError: options.onUncorrelatedError,
      onUnhandledRequest: options.onUnhandledRequest,
      requestIdPrefix: options.requestIdPrefix ?? "r",
      requestTimeoutMs: options.requestTimeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS,
      unrefTimers: options.unrefTimers ?? false,
      userDevice: options.userDevice,
      workingSessionCount: options.workingSessionCount
    };
  }
  get defaultRequestTimeoutMs() {
    return this.options.requestTimeoutMs;
  }
  /** Whether the bound generation's canonical owner admits `clarify_batch` on `prompt.submit`. */
  get clarifyBatch() {
    return this.backendClarifyBatch;
  }
  /** Whether the bound generation's backend keeps `client.activity` reports; a client sends none otherwise. */
  get clientActivity() {
    return this.backendClientActivity;
  }
  /** Whether the bound generation's backend reads `sessions: []` with `can_alert: true` as presence at
   *  this computer; an older one reads it as a withdrawal, so a client sends it only when this is true. */
  get clientActivityConnection() {
    return this.backendClientActivityConnection;
  }
  /** Whether the bound generation's backend supports cursor-paged `projects.tree` / `projects.project_sessions`. */
  get projectSessionsPaging() {
    return this.backendProjectSessionsPaging;
  }
  /** Resolves once the bound generation's `client.capabilities` answer (or refusal) has settled. */
  waitForCapabilities() {
    return this.capabilitiesReady ?? Promise.resolve();
  }
  get connected() {
    return this.transport !== null;
  }
  /**
   * Ms since the last frame received on the bound generation (0 before the
   * first attach). Read at a socket's close edge it is the blind interval:
   * how long the client saw nothing while the transport was already gone.
   */
  get silenceMs() {
    return this.lastLivenessAt === 0 ? 0 : Math.max(0, Date.now() - this.lastLivenessAt);
  }
  /** Bind a new connection generation. Any previous generation's heartbeat stops; its pending calls are the owner's to reject. */
  attach(transport) {
    this.stopHeartbeat();
    this.transport = transport;
    this.lastLivenessAt = Date.now();
    this.backendCountsDeclines = false;
    this.backendReplySurface = false;
    this.backendClarifyBatch = false;
    this.backendClientActivity = false;
    this.backendClientActivityConnection = false;
    this.backendProjectSessionsPaging = false;
    this.backendDeviceBridge = false;
    this.backendDeviceProfiles = false;
    this.backendDeviceConnections = false;
    this.backendDeviceAllowlist = false;
    this.capabilitiesReady = null;
    if (this.options.desktopLocal()) {
      this.request("client.capabilities", { desktop_local: true }).catch(() => void 0);
    }
  }
  /** Drop the transport and fail every in-flight call with `error`. */
  detach(error) {
    this.stopHeartbeat();
    this.transport = null;
    this.backendClientActivity = false;
    this.backendClientActivityConnection = false;
    this.backendProjectSessionsPaging = false;
    this.backendDeviceBridge = false;
    this.backendDeviceProfiles = false;
    this.backendDeviceConnections = false;
    this.backendDeviceAllowlist = false;
    this.announcedTo = null;
    this.capabilitiesReady = null;
    this.rejectAllPending(error);
  }
  /** True while `transport` is the bound generation (owners gate stale socket callbacks on this). */
  owns(transport) {
    return this.transport === transport;
  }
  submissionParams(method, params) {
    if (method !== "prompt.submit" && method !== "prompt.replace_queued") {
      return params;
    }
    if (!this.backendReplySurface || !this.options.replySurface || params.surface != null) {
      return params;
    }
    return { ...params, surface: this.options.replySurface };
  }
  request(method, params = {}, timeoutMs = this.options.requestTimeoutMs, signal, notConnectedError = () => new GatewayTransportError("not_connected", "gateway not connected")) {
    const transport = this.transport;
    if (!transport) {
      return Promise.reject(notConnectedError());
    }
    if (signal?.aborted) {
      return Promise.reject(new DOMException("Aborted", "AbortError"));
    }
    const id = this.options.createRequestId(++this.nextId);
    return new Promise((resolve, reject) => {
      let onAbort;
      const detachAbort = () => {
        if (onAbort && signal) {
          signal.removeEventListener("abort", onAbort);
        }
      };
      const pending = {
        resolve: (value) => {
          detachAbort();
          resolve(value);
        },
        reject: (error) => {
          detachAbort();
          reject(error);
        }
      };
      if (timeoutMs > 0) {
        pending.timer = setTimeout(() => {
          if (this.pending.delete(id)) {
            detachAbort();
            const seconds = Math.round(timeoutMs / 1e3);
            reject(new GatewayTransportError("no_reply", requestTimedOutText(seconds, method)));
          }
        }, timeoutMs);
        if (this.options.unrefTimers) {
          unrefTimer(pending.timer);
        }
      }
      if (signal) {
        onAbort = () => {
          this.clearPending(id);
          detachAbort();
          reject(new DOMException("Aborted", "AbortError"));
        };
        signal.addEventListener("abort", onAbort, { once: true });
      }
      this.pending.set(id, pending);
      try {
        transport.send(JSON.stringify({ jsonrpc: "2.0", id, method, params: this.submissionParams(method, params) }));
      } catch (error) {
        this.clearPending(id);
        detachAbort();
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    });
  }
  /**
   * Register a handler for server→client requests (clarify, approval, sudo,
   * …). Handlers are tried in registration order until one accepts (returns
   * anything but `false`); an unhandled request is answered `-32601` so the
   * backend never waits out its deadline against a client that cannot answer.
   */
  onRequest(handler) {
    this.requestHandlers.push(handler);
    return () => {
      const index = this.requestHandlers.indexOf(handler);
      if (index >= 0) {
        this.requestHandlers.splice(index, 1);
      }
    };
  }
  /**
   * Deliver a server request to the handlers. Live frames arrive through
   * `handleFrame`; owners call this directly for `open_requests` returned by a
   * reconnect replay (`replayed: true`) so an unanswered question survives a
   * dropped socket.
   */
  deliverRequest(id, method, params, replayed = false) {
    let settled = false;
    const send = (frame) => {
      if (settled) {
        return true;
      }
      const transport = this.transport;
      if (!transport) {
        return false;
      }
      try {
        transport.send(JSON.stringify({ jsonrpc: "2.0", id, ...frame }));
      } catch {
        return false;
      }
      settled = true;
      return true;
    };
    const request = {
      id,
      method,
      params,
      replayed,
      respond: (result) => send({ result }),
      fail: (code, message) => send({ error: { code, message } }),
      decline: (message) => {
        if (this.backendCountsDeclines) {
          void send({ error: { code: JSON_RPC_SESSION_NOT_SHOWN, message } });
        }
      }
    };
    if (method.startsWith("device.") && (!this.transport || this.deviceDeclaredTo !== this.transport)) {
      request.fail(DEVICE_NOT_THIS, "This computer was not offered on this connection.");
      return true;
    }
    for (const handler of this.requestHandlers) {
      let accepted;
      try {
        accepted = handler(request);
      } catch (error) {
        request.fail(JSON_RPC_INTERNAL_ERROR, `server request handler crashed: ${method}`);
        this.options.onRequestHandlerError?.(error instanceof Error ? error : new Error(String(error)), {
          id,
          method,
          params
        });
        return false;
      }
      if (accepted !== false) {
        return true;
      }
    }
    request.fail(JSON_RPC_METHOD_NOT_FOUND, `no handler for server request: ${method}`);
    this.options.onUnhandledRequest?.({ id, method, params });
    return false;
  }
  deliverOpenRequests(result) {
    const open = result?.open_requests;
    if (!Array.isArray(open)) {
      return;
    }
    for (const entry of open) {
      if (typeof entry?.id === "string" && typeof entry.method === "string") {
        const params = entry.params && typeof entry.params === "object" ? entry.params : {};
        this.deliverRequest(entry.id, entry.method, params, true);
      }
    }
  }
  /** End the current silence episode: cancel any armed re-probe and invalidate any in-flight probe's episode. */
  endStallProbeEpisode() {
    if (this.stallProbeTimer !== null) {
      clearTimeout(this.stallProbeTimer);
      this.stallProbeTimer = null;
    }
    this.stallProbeEpisode += 1;
    this.stallProbeEpisodeProbed = false;
    this.stallProbeFailures = 0;
  }
  /** Record inbound liveness and cancel any armed deferred stall re-probe. */
  recordLiveness() {
    this.lastLivenessAt = Date.now();
    this.endStallProbeEpisode();
  }
  /** Settle the ping or pending call this response answers; an unknown id is ignored. */
  settleResponse(id, frame) {
    if (typeof id === "string" && this.outstandingPings.delete(id)) {
      this.recordLiveness();
      return;
    }
    const call = this.pending.get(id);
    if (!call) {
      return;
    }
    this.recordLiveness();
    this.clearPending(id);
    if (frame.error) {
      call.reject(jsonRpcErrorFromFrame(frame.error));
      return;
    }
    this.deliverOpenRequests(frame.result);
    call.resolve(frame.result);
  }
  /**
   * Route one inbound frame: a response settles its pending call, an error
   * frame with no request id reaches `onUncorrelatedError`, an `event`
   * notification reaches `onEvent`, a server→client request reaches the
   * `onRequest` handlers. Returns the decoded frame so the owner can act
   * on it too (mirror it, record seq, …) or `null` when the text was not
   * JSON or not a JSON object (`null`, a scalar).
   */
  handleFrame(text) {
    let frame;
    try {
      frame = JSON.parse(text);
    } catch {
      return null;
    }
    if (!frame || typeof frame !== "object") {
      return null;
    }
    if (this.options.heartbeatLiveness === "any-inbound") {
      this.recordLiveness();
    }
    if (isServerRequestFrame(frame)) {
      const params = frame.params && typeof frame.params === "object" ? frame.params : {};
      this.deliverRequest(frame.id, frame.method, params);
      return frame;
    }
    if (frame.id !== void 0 && frame.id !== null) {
      this.settleResponse(frame.id, frame);
      return frame;
    }
    if (frame.error) {
      this.options.onUncorrelatedError?.(jsonRpcErrorFromFrame(frame.error));
      return frame;
    }
    if (frame.method === "event" && frame.params && typeof frame.params.type === "string") {
      if (frame.params.type === "gateway.ready") {
        this.handshake(frame.params);
      }
      this.options.onEvent?.(frame.params);
    }
    return frame;
  }
  /**
   * Open the connection with ONE request: the folded handshake when the backend advertised it,
   * otherwise the `client.capabilities` probe every client has sent since server→client requests
   * existed. The ready frame is the only thing that can decide — it arrives before the client's first
   * frame — and it is advisory, not a promise: a backend that answers the fold with an error (`-32601`
   * from one that does not know it) gets the legacy sequence on the SAME socket through
   * `onUnsupported`. Either way the client label follows in a call of its own.
   */
  handshake(ready) {
    this.backendReplySurface = ready.payload?.reply_surface === true;
    const transport = this.transport;
    const hello = this.options.helloHandshake;
    if (!hello || ready.payload?.resumed_handshake !== true) {
      this.capabilitiesReady = this.probeCapabilities(transport);
      this.announceClient(transport);
      return;
    }
    this.capabilitiesReady = this.request("client.hello", hello.params(), hello.timeoutMs).then(
      (result) => {
        if (this.transport === transport) {
          this.adoptCapabilities(result?.capabilities_result);
          hello.onResult(result ?? {});
        }
      },
      () => {
        if (this.transport !== transport) {
          return;
        }
        hello.onUnsupported();
        return this.probeCapabilities(transport);
      }
    ).catch(() => void 0);
    this.announceClient(transport);
  }
  /**
   * Tell the backend, once per connection generation, that this client answers
   * server→client requests (a handler result or `-32601`). Without it a
   * backend treats a WebSocket client as a build that predates server requests
   * and fails every clarify/approval/… for it immediately instead of stalling
   * the agent for the full deadline. An older backend answers `-32601` here;
   * that is ignored.
   */
  probeCapabilities(transport) {
    return this.request("client.capabilities", { server_requests: true }).then((result) => {
      if (this.transport === transport) {
        this.adoptCapabilities(result);
      }
    }).catch(() => void 0);
  }
  /** Record what the bound generation's backend may send / keeps (either handshake path's answer). */
  adoptCapabilities(result) {
    const hadClientActivity = this.backendClientActivity;
    const hadClientActivityConnection = this.backendClientActivityConnection;
    this.backendCountsDeclines = result?.declines_not_shown === true;
    this.backendClarifyBatch = result?.canonical_clarify_batch === true;
    this.backendClientActivity = result?.client_activity === true;
    this.backendClientActivityConnection = result?.client_activity_connection === true;
    this.backendProjectSessionsPaging = result?.project_sessions_paging === true;
    this.backendDeviceBridge = result?.device_bridge === true;
    this.backendDeviceProfiles = result?.device_bridge_profiles === true;
    this.backendDeviceConnections = result?.device_bridge_connections === true;
    this.backendDeviceAllowlist = result?.device_bridge_allowlist === true;
    if (this.backendDeviceBridge) {
      this.redeclareDevice();
    }
    if (!hadClientActivity && this.backendClientActivity || !hadClientActivityConnection && this.backendClientActivityConnection) {
      this.options.onCapabilitiesChange?.();
    }
  }
  /** (Re)send the bound generation's user device declaration — on its capabilities answer and on a setting change. */
  redeclareDevice() {
    const transport = this.transport;
    this.deviceDeclarations = this.deviceDeclarations.then(() => this.declareDevice(transport));
  }
  async declareDevice(transport) {
    const read = this.options.userDevice;
    if (!read || !transport || this.transport !== transport || !this.backendDeviceBridge) {
      return;
    }
    const device = this.deviceForBackend(await Promise.resolve(read()).catch(() => null));
    if (this.transport !== transport || !device && this.deviceDeclaredTo !== transport) {
      return;
    }
    this.deviceDeclaredTo = device && device.mode !== "off" ? transport : null;
    await this.request("client.capabilities", { device }).catch(() => void 0);
  }
  /** An older backend refuses the keys it does not advertise (`off_profiles`, `connection_id`): it gets the
   *  computer without them (the app still refuses those agents). */
  deviceForBackend(device) {
    if (device && ("on_profiles" in device || device.mode === "off" && device.connection_id)) {
      return this.backendDeviceAllowlist ? device : null;
    }
    if (!device || !("off_profiles" in device)) {
      return device;
    }
    const { connection_id, off_profiles, ...rest } = device;
    return {
      ...rest,
      ...this.backendDeviceProfiles ? { off_profiles } : {},
      ...this.backendDeviceConnections ? { connection_id } : {}
    };
  }
  /**
   * Which client this is, once per connection generation, after the handshake request and in a call of
   * its own: an older backend refuses just this one, which is ignored. The host may still be reading
   * its version, so it can follow other requests.
   */
  announceClient(transport) {
    if (!transport || this.announcedTo === transport) {
      return;
    }
    this.announcedTo = transport;
    void Promise.resolve(this.options.clientIdentity()).then((client) => client && this.transport === transport ? this.request("client.capabilities", { client }) : void 0).catch(() => {
      if (this.announcedTo === transport) {
        this.announcedTo = null;
      }
    });
  }
  /**
   * Begin the `gateway.ping` keepalive on the bound transport. Only call when
   * `gateway.ready.heartbeat` advertised support — an older backend would
   * answer with -32601 and never count as alive. What counts as liveness is
   * `heartbeatLiveness`; a full deadline without it drops the transport.
   */
  startHeartbeat() {
    this.stopHeartbeat();
    this.lastLivenessAt = Date.now();
    const transport = this.transport;
    if (!transport || this.options.heartbeatIntervalMs <= 0 || this.options.heartbeatDeadlineMs <= 0) {
      return;
    }
    let lastPingAt = 0;
    let lastTickAt = Date.now();
    let previousTickLate = false;
    let graceProbeSent = false;
    this.heartbeatTimer = setInterval(() => {
      if (this.transport !== transport) {
        return;
      }
      const now = Date.now();
      const late = now - lastTickAt >= this.options.heartbeatIntervalMs * LATE_TICK_INTERVALS;
      const stalled = late && !previousTickLate;
      lastTickAt = now;
      previousTickLate = late;
      const unanswered = lastPingAt > this.lastLivenessAt;
      if (!unanswered) {
        graceProbeSent = false;
        this.endStallProbeEpisode();
      }
      if (unanswered && now - this.lastLivenessAt >= this.options.heartbeatDeadlineMs) {
        if (!stalled || graceProbeSent) {
          this.failHeartbeat(new GatewayTransportError("disconnected", "WebSocket heartbeat acknowledgement timed out"));
          return;
        }
        graceProbeSent = true;
      }
      if (this.options.workingSessionCount !== void 0 && unanswered && this.pending.size > 0 && this.activeStallProbe === null && !this.stallProbeEpisodeProbed && now - this.lastLivenessAt >= this.options.heartbeatIntervalMs) {
        this.runStallProbe();
      }
      const id = `heartbeat-${++this.heartbeatSequence}`;
      this.outstandingPings.add(id);
      if (this.outstandingPings.size > MAX_OUTSTANDING_PINGS) {
        this.outstandingPings.delete(this.outstandingPings.values().next().value);
      }
      lastPingAt = now;
      try {
        transport.send(JSON.stringify({ jsonrpc: "2.0", id, method: "gateway.ping", params: {} }));
      } catch (error) {
        this.failHeartbeat(error instanceof Error ? error : new Error(String(error)));
      }
    }, this.options.heartbeatIntervalMs);
    if (this.options.unrefTimers) {
      unrefTimer(this.heartbeatTimer);
    }
  }
  stopHeartbeat() {
    this.outstandingPings.clear();
    if (this.heartbeatTimer !== null) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    this.endStallProbeEpisode();
    this.activeStallProbe = null;
  }
  /**
   * One liveness probe for the current silence episode. Success (or a
   * `-32601` from a backend older than the ping) proves the transport and
   * resets the streak; a failure is judged by `decideLivenessForceClose` —
   * deferred work gets exactly one bounded re-probe, everything else drops
   * the transport through the same `onHeartbeatFailure` exit the heartbeat
   * deadline uses, so the reconnect owner's ladder, close attribution, and
   * replay contract are unchanged.
   */
  runStallProbe() {
    const transport = this.transport;
    if (!transport) {
      return;
    }
    const episode = this.stallProbeEpisode;
    const probeId = ++this.stallProbeSeq;
    this.activeStallProbe = probeId;
    this.stallProbeEpisodeProbed = true;
    probeGatewayLiveness(this).then(
      () => {
        if (this.transport !== transport || this.activeStallProbe !== probeId) {
          return;
        }
        this.activeStallProbe = null;
        if (episode !== this.stallProbeEpisode) {
          return;
        }
        this.stallProbeFailures = 0;
        this.stallProbeEpisodeProbed = false;
      },
      (error) => {
        if (this.transport !== transport || this.activeStallProbe !== probeId) {
          return;
        }
        this.activeStallProbe = null;
        if (episode !== this.stallProbeEpisode) {
          return;
        }
        if (error instanceof JsonRpcGatewayError && error.code === -32601) {
          this.stallProbeFailures = 0;
          this.stallProbeEpisodeProbed = false;
          return;
        }
        this.stallProbeFailures += 1;
        const decision = decideLivenessForceClose({
          consecutiveFailures: this.stallProbeFailures,
          workingSessionCount: this.options.workingSessionCount?.() ?? 0
        });
        if (!decision.close) {
          const timer = setTimeout(() => {
            this.stallProbeTimer = null;
            if (this.transport === transport && this.activeStallProbe === null && episode === this.stallProbeEpisode) {
              this.runStallProbe();
            }
          }, LIVENESS_REPROBE_DELAY_MS);
          if (this.options.unrefTimers) {
            unrefTimer(timer);
          }
          this.stallProbeTimer = timer;
          return;
        }
        this.failHeartbeat(
          new GatewayTransportError(
            "disconnected",
            error instanceof Error ? `WebSocket stalled: liveness probe failed (${error.message})` : "WebSocket stalled: liveness probe failed"
          )
        );
      }
    );
  }
  failHeartbeat(error) {
    this.stopHeartbeat();
    this.options.onHeartbeatFailure?.(error);
  }
  clearPending(id) {
    const call = this.pending.get(id);
    if (call?.timer) {
      clearTimeout(call.timer);
    }
    this.pending.delete(id);
  }
  rejectAllPending(error) {
    for (const [id, call] of this.pending) {
      if (call.timer) {
        clearTimeout(call.timer);
      }
      this.pending.delete(id);
      call.reject(error);
    }
  }
};

// apps/shared/src/websocket-url.ts
var BROWSER_NATIVE_DIAL = "browser";

// apps/shared/src/json-rpc-gateway.ts
var WS_CLOSE_GATEWAY_UNAVAILABLE = 4513;
var WS_CLOSE_GATEWAY_LOST = 4514;
function isRelayGatewayCloseCode(code) {
  return code === WS_CLOSE_GATEWAY_UNAVAILABLE || code === WS_CLOSE_GATEWAY_LOST;
}
var ANY = "*";
var DEFAULT_REQUEST_TIMEOUT_MS2 = 12e4;
var isGatewayReady = (event) => event.type === "gateway.ready";
var REPLAY_REQUEST_TIMEOUT_MS = 1e4;
var DEFAULT_CONNECT_TIMEOUT_MS = 15e3;
function isGatewayWebSocketUrl(value) {
  if (typeof value !== "string") {
    return false;
  }
  try {
    const protocol = new URL(value).protocol;
    return protocol === "ws:" || protocol === "wss:";
  } catch {
    return false;
  }
}
var GatewayEventHub = class {
  handlers = /* @__PURE__ */ new Map();
  on(type, handler) {
    let set = this.handlers.get(type);
    if (!set) {
      set = /* @__PURE__ */ new Set();
      this.handlers.set(type, set);
    }
    set.add(handler);
    return () => set?.delete(handler);
  }
  onAny(handler) {
    return this.on(ANY, handler);
  }
  dispatch(event) {
    for (const handler of this.handlers.get(event.type) ?? []) {
      handler(event);
    }
    for (const handler of this.handlers.get(ANY) ?? []) {
      handler(event);
    }
  }
};
var socketTransport = (socket) => ({
  send: (text) => {
    if (socket.readyState !== WebSocket.OPEN) {
      throw new GatewayTransportError("not_connected", "socket is not open");
    }
    socket.send(text);
  }
});
var REPLAY_CURSOR_MAX = 256;
var backendKey = (url) => {
  try {
    const parsed = new URL(url);
    parsed.searchParams.delete("ticket");
    parsed.searchParams.delete("token");
    const nativeDial = parsed.searchParams.get("native_dial");
    if (nativeDial !== null && nativeDial !== BROWSER_NATIVE_DIAL) {
      parsed.searchParams.set("native_dial", "native");
    }
    return parsed.toString();
  } catch {
    return url;
  }
};
var replaySessionGone = (error) => error?.data?.reason === "not_found";
var JsonRpcGatewayClient = class {
  socket = null;
  state = "idle";
  lastClose = null;
  channel;
  events = new GatewayEventHub();
  /** Last observed event seq per session_id — drives lossless reconnect replay. */
  lastSeenSeq = /* @__PURE__ */ new Map();
  /** Invalidates an interrupted replay so its async cleanup cannot own a replacement socket. */
  replayGeneration = 0;
  /**
   * While a replay fetch is in flight, live seq'd frames for the sessions
   * being replayed are parked here instead of dispatching immediately.
   * Without this hold, a live frame racing the replay response is dispatched
   * twice (once live, once when the replay returns the same seq) or, worse,
   * advances the watermark so the gap events the replay carries get skipped.
   */
  replayHold = null;
  /**
   * Server process identity for the replay contract (from gateway.ready /
   * session.events.since). Seq counters are in-process on the backend, so a
   * restart resets them while we still hold high watermarks — without this
   * check events_since(sid, 97) returns [] + truncated=false forever and we
   * silently believe nothing was missed.
   */
  replayEpoch = null;
  /** Canonical authorities number events per session; a session's own epoch outranks the process one. */
  replayEpochBySession = /* @__PURE__ */ new Map();
  /** The backend (dial URL without its credential) being dialed; what ``helloBackendUrl`` is compared against. */
  dialedUrl = null;
  /**
   * The URL whose ``gateway.ready`` advertised ``resumed_handshake`` — the backend serves the folded
   * handshake. Remembered so the NEXT reconnect can arm its replay for the fold (one request carrying
   * every watermark) instead of racing it with one ``session.events.since`` per session. Null until a
   * ready frame proves it, so every other backend keeps the open-time fan-out unchanged.
   */
  helloBackendUrl = null;
  /**
   * Replay generation whose per-session requests wait for the ready frame because this reconnect was
   * armed for the fold (``client.hello``) — the fold's answer fills the same hold, and a backend that
   * answers it with an error (or whose ready does not advertise it after all) gets the fan-out instead.
   */
  deferredReplay = null;
  /** Bounds the wait for the ready frame on a generation armed for the fold. */
  deferredReplayTimer = null;
  stateHandlers = /* @__PURE__ */ new Set();
  capabilityHandlers = /* @__PURE__ */ new Set();
  options;
  /**
   * This client is the Desktop app on the backend's own machine, read at each socket open
   * (`JsonRpcRequestChannelOptions.desktopLocal`). Only the Desktop's client knows; others are not.
   */
  isDesktopLocal() {
    return false;
  }
  /**
   * This client is about to close its own live socket (never a peer close), once per socket, while
   * the generation is still bound. The server only sees an unexplained close code (1005), so an
   * app override records *reason* where its support logs live; a no-op by default.
   */
  onClientClose(_reason) {
  }
  /** A diagnostic hook never aborts the close it reports. */
  reportClientClose(reason) {
    try {
      this.onClientClose(reason);
    } catch {
    }
  }
  /** Synchronously known client identity included in `client.hello.capabilities`; none by default. */
  clientIdentitySync() {
    const identity = this.clientIdentity();
    if (identity && typeof identity.then === "function") {
      void Promise.resolve(identity).catch(() => void 0);
      return null;
    }
    return identity;
  }
  /** Which client this is, announced once per connection on its first `gateway.ready` (`JsonRpcRequestChannelOptions.clientIdentity`); none by default. */
  clientIdentity() {
    return null;
  }
  /**
   * The user's own computer this client offers a backend on another machine
   * (`JsonRpcRequestChannelOptions.userDevice`); none by default. Only the Desktop's client offers one.
   */
  userDevice() {
    return null;
  }
  constructor(options = {}) {
    this.options = {
      closedErrorMessage: options.closedErrorMessage ?? "WebSocket closed",
      connectErrorMessage: options.connectErrorMessage ?? "WebSocket connection failed",
      connectTimeoutMs: options.connectTimeoutMs ?? DEFAULT_CONNECT_TIMEOUT_MS,
      createRequestId: options.createRequestId ?? ((nextId) => `${options.requestIdPrefix ?? "r"}${nextId}`),
      heartbeatDeadlineMs: options.heartbeatDeadlineMs ?? DEFAULT_HEARTBEAT_DEADLINE_MS,
      heartbeatIntervalMs: options.heartbeatIntervalMs ?? DEFAULT_HEARTBEAT_INTERVAL_MS,
      notConnectedErrorMessage: options.notConnectedErrorMessage ?? "gateway not connected",
      onSocketClose: options.onSocketClose ?? (() => false),
      replay: options.replay ?? true,
      replySurface: options.replySurface ?? null,
      requestIdPrefix: options.requestIdPrefix ?? "r",
      onRequestHandlerError: options.onRequestHandlerError,
      onUncorrelatedError: options.onUncorrelatedError,
      onUnhandledRequest: options.onUnhandledRequest,
      requestTimeoutMs: options.requestTimeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS2,
      workingSessionCount: options.workingSessionCount ?? (() => 0),
      socketFactory: options.socketFactory
    };
    this.channel = new JsonRpcRequestChannel({
      clientIdentity: () => this.clientIdentity(),
      replySurface: this.options.replySurface,
      createRequestId: this.options.createRequestId,
      desktopLocal: () => this.isDesktopLocal(),
      heartbeatDeadlineMs: this.options.heartbeatDeadlineMs,
      heartbeatIntervalMs: this.options.heartbeatIntervalMs,
      // Desktop/web and the TUI alike count any inbound frame as liveness
      // (#115251): streamed deltas are life; only a silent drop trips the
      // deadline.
      heartbeatLiveness: "any-inbound",
      helloHandshake: {
        params: () => this.helloParams(),
        onResult: (result) => this.applyHelloFold(result),
        onUnsupported: () => this.fanOutDeferredReplay(),
        timeoutMs: REPLAY_REQUEST_TIMEOUT_MS
      },
      onCapabilitiesChange: () => {
        for (const handler of this.capabilityHandlers) {
          handler();
        }
      },
      onEvent: (event) => this.handleEvent(event),
      onHeartbeatFailure: (error) => this.invalidate(error.message, `heartbeat: ${error.message}`),
      onRequestHandlerError: this.options.onRequestHandlerError,
      onUncorrelatedError: this.options.onUncorrelatedError,
      onUnhandledRequest: this.options.onUnhandledRequest,
      requestTimeoutMs: this.options.requestTimeoutMs,
      userDevice: () => this.userDevice(),
      workingSessionCount: this.options.workingSessionCount
    });
  }
  get connectionState() {
    return this.state;
  }
  /** Code and reason of the most recent socket close event on this client, cleared on each connect(). */
  get lastSocketClose() {
    return this.lastClose;
  }
  /**
   * Ms this client has seen no inbound frame (0 before the first attach).
   * Read at the close edge it is how long the transport was already gone
   * while the user watched.
   */
  get silenceMs() {
    return this.channel.silenceMs;
  }
  /** The connected canonical owner admits `clarify_batch` on `prompt.submit` (`client.capabilities`). */
  get backendClarifyBatch() {
    return this.channel.clarifyBatch;
  }
  /** The connected backend keeps `client.activity` reports (`client.capabilities`); send none otherwise. */
  get clientActivity() {
    return this.channel.clientActivity;
  }
  /** The connected backend keeps a connection-level presence record (`client_activity_connection`). */
  get clientActivityConnection() {
    return this.channel.clientActivityConnection;
  }
  /** The connected backend supports cursor-paged `projects.tree` / `projects.project_sessions` (`client.capabilities`). */
  get projectSessionsPaging() {
    return this.channel.projectSessionsPaging;
  }
  /** Resolves once the connected backend's `client.capabilities` handshake has settled. */
  waitForCapabilities() {
    return this.channel.waitForCapabilities();
  }
  /** Re-send the user device declaration (the setting changed); a no-op off a `device_bridge` backend. */
  redeclareDevice() {
    this.channel.redeclareDevice();
  }
  async connect(wsUrl) {
    const invalidUrl = () => {
      const got = typeof wsUrl === "string" ? JSON.stringify(wsUrl) : `type "${typeof wsUrl}"`;
      return new Error(`gateway connect() requires a ws:// or wss:// URL string, got ${got}`);
    };
    if (!isGatewayWebSocketUrl(wsUrl)) {
      throw invalidUrl();
    }
    if (this.socket && this.socket.readyState === WebSocket.OPEN || this.state === "connecting") {
      return;
    }
    const dialed = backendKey(wsUrl);
    if (this.dialedUrl !== dialed) {
      this.helloBackendUrl = null;
    }
    this.dialedUrl = dialed;
    this.lastClose = null;
    this.setState("connecting");
    let socket;
    try {
      socket = this.options.socketFactory?.(wsUrl) ?? new WebSocket(wsUrl);
    } catch (error) {
      this.setState("error");
      throw error;
    }
    const transport = socketTransport(socket);
    this.socket = socket;
    this.channel.stopHeartbeat();
    socket.addEventListener("message", (message) => {
      if (this.socket !== socket) {
        return;
      }
      const text = wireFrameText(message.data);
      if (text !== null) {
        this.channel.handleFrame(text);
      }
    });
    socket.addEventListener("close", (event) => {
      if (this.socket !== socket) {
        return;
      }
      const closeInfo = {
        code: event.code,
        reason: typeof event.reason === "string" ? event.reason : ""
      };
      this.lastClose = closeInfo;
      if (this.options.onSocketClose(closeInfo)) {
        return;
      }
      this.dropSocket(new GatewayTransportError("disconnected", this.closeErrorMessage(closeInfo)));
    });
    await new Promise((resolve, reject) => {
      let settled = false;
      let timer;
      const cleanup = () => {
        if (timer !== void 0) {
          clearTimeout(timer);
        }
        socket.removeEventListener("open", onOpen);
        socket.removeEventListener("error", onError);
        socket.removeEventListener("close", onClose);
      };
      const onOpen = () => {
        if (settled || this.socket !== socket) {
          return;
        }
        settled = true;
        cleanup();
        this.channel.attach(transport);
        this.startReplay();
        this.setState("open");
        resolve();
      };
      const onError = () => {
        if (settled || this.socket !== socket) {
          return;
        }
        settled = true;
        cleanup();
        this.setState("error");
        reject(this.connectFailure("WebSocket error before open"));
      };
      const onClose = (event) => {
        if (settled) {
          return;
        }
        settled = true;
        cleanup();
        if (this.socket === socket) {
          this.socket = null;
          this.setState("error");
        }
        reject(
          this.connectFailure(
            `WebSocket closed during handshake: code ${event.code}${event.reason ? ` ${event.reason}` : ""}`
          )
        );
      };
      socket.addEventListener("open", onOpen, { once: true });
      socket.addEventListener("error", onError, { once: true });
      socket.addEventListener("close", onClose, { once: true });
      if (this.options.connectTimeoutMs > 0) {
        timer = setTimeout(() => {
          if (settled) {
            return;
          }
          settled = true;
          cleanup();
          if (this.socket === socket) {
            this.reportClientClose(`handshake timeout: no open within ${this.options.connectTimeoutMs} ms`);
            try {
              socket.close();
            } catch {
            }
            this.socket = null;
            this.setState("error");
          }
          reject(this.connectFailure(`no WebSocket open within ${this.options.connectTimeoutMs} ms`));
        }, this.options.connectTimeoutMs);
      }
    });
  }
  connectFailure(detail) {
    return new GatewayTransportError("unreachable", `${this.options.connectErrorMessage} (${detail})`);
  }
  closeErrorMessage(close) {
    if (!isRelayGatewayCloseCode(close.code)) {
      return this.options.closedErrorMessage;
    }
    const detail = close.reason ? `code ${close.code}: ${close.reason}` : `code ${close.code}`;
    return `${this.options.closedErrorMessage} (${detail})`;
  }
  /** *reason* names why this client closes its own socket (`onClientClose`). */
  close(reason = "close") {
    this.invalidate(this.options.closedErrorMessage, reason);
  }
  /**
   * Invalidate the current socket generation after an ambiguous transport
   * outcome. The outer connection owner decides whether/when to reconnect.
   * *reason* (default: *message*) is reported once to `onClientClose`.
   */
  invalidate(message = this.options.closedErrorMessage, reason = message) {
    const socket = this.socket;
    if (!socket) {
      return;
    }
    if (socket.readyState === WebSocket.CONNECTING || socket.readyState === WebSocket.OPEN) {
      this.reportClientClose(reason);
    }
    this.dropSocket(new GatewayTransportError("disconnected", message));
    try {
      socket.close();
    } catch {
    }
  }
  on(type, handler) {
    return this.events.on(type, handler);
  }
  onAny(handler) {
    return this.events.onAny(handler);
  }
  onEvent(handler) {
    return this.onAny(handler);
  }
  /**
   * Server→client requests (clarify, approval, sudo, …). Live frames and
   * `open_requests` re-delivered after a reconnect both arrive here; the
   * latter carry `replayed: true`.
   */
  onRequest(handler) {
    return this.channel.onRequest(handler);
  }
  /** Notify when `clientActivity` or `clientActivityConnection` flips to `true` after a handshake answer. */
  onCapabilitiesChange(handler) {
    this.capabilityHandlers.add(handler);
    return () => this.capabilityHandlers.delete(handler);
  }
  onState(handler) {
    this.stateHandlers.add(handler);
    handler(this.state);
    return () => this.stateHandlers.delete(handler);
  }
  request(method, params = {}, timeoutMs = this.options.requestTimeoutMs, signal) {
    const notConnected = () => new GatewayTransportError("not_connected", this.options.notConnectedErrorMessage);
    if (!this.socket || this.socket.readyState !== WebSocket.OPEN) {
      return Promise.reject(notConnected());
    }
    return this.channel.request(method, params, timeoutMs, signal, notConnected);
  }
  handleEvent(event) {
    if (isGatewayReady(event)) {
      if (event.payload?.resumed_handshake === true) {
        this.helloBackendUrl = this.dialedUrl;
        this.clearDeferredReplayTimer();
      } else {
        this.fanOutDeferredReplay();
      }
      if (event.payload?.heartbeat === true) {
        this.channel.startHeartbeat();
      }
      const epoch = event.payload?.replay_epoch;
      if (typeof epoch === "string" && epoch) {
        this.adoptReplayEpoch(epoch);
      }
    }
    const sid = event.session_id;
    const seqValue = event.seq;
    if (this.replayHold && sid && typeof seqValue === "number" && this.replayHold.has(sid)) {
      this.replayHold.get(sid)?.events.push(event);
      return;
    }
    if (sid) {
      this.adoptSessionReplayEpoch(sid, event.replay_epoch);
    }
    this.recordSeq(event);
    this.dispatchEvent(event);
  }
  /**
   * Track each session's last observed event seq. Events without a seq
   * (legacy backend, session-less globals) leave the map untouched.
   */
  recordSeq(event) {
    const sid = event.session_id;
    const seq = event.seq;
    if (!sid || typeof seq !== "number" || !Number.isFinite(seq)) {
      return;
    }
    const prev = this.lastSeenSeq.get(sid) ?? 0;
    if (seq > prev) {
      this.advanceCursor(sid, seq);
    }
  }
  /** Move a session's cursor to `seq` as its most recent; retire the least recently advanced. */
  advanceCursor(sid, seq) {
    this.lastSeenSeq.delete(sid);
    this.lastSeenSeq.set(sid, seq);
    for (const oldest of this.lastSeenSeq.keys()) {
      if (this.lastSeenSeq.size <= REPLAY_CURSOR_MAX) {
        break;
      }
      if (this.replayHold?.has(oldest)) {
        continue;
      }
      const latest = this.lastSeenSeq.get(oldest);
      const epoch = this.replayEpochBySession.get(oldest);
      this.lastSeenSeq.delete(oldest);
      this.replayEpochBySession.delete(oldest);
      this.dispatchEvent({ type: "session.replay_gap", session_id: oldest, payload: { replay_epoch: epoch, latest_seq: latest } });
    }
  }
  /** Test/telemetry hook: current last-seen seq map snapshot. */
  getSeqWatermarks() {
    return Object.fromEntries(this.lastSeenSeq);
  }
  /**
   * Wait for this session's reconnect replay AND parked live frames to dispatch.
   * True includes bounded timeout/unsupported-method fallback and an epoch
   * change on the still-open socket (backend restart: nothing will replay, so
   * REST is authoritative); false means the socket was lost and a pending
   * history read must be abandoned (the next open re-reads).
   * Unobserved sessions and replay-disabled feeds have no barrier.
   */
  sessionReplayBarrier(sessionId) {
    const pending = this.replayHold?.get(sessionId)?.promise;
    if (pending) {
      return pending;
    }
    if (this.options.replay && this.lastSeenSeq.has(sessionId) && this.socket?.readyState !== WebSocket.OPEN) {
      return Promise.resolve(false);
    }
    return void 0;
  }
  /**
   * After a reconnect, ask the gateway to replay every event newer than our per-session watermarks.
   * Replayed frames go through the SAME dispatchEvent path as live frames, gated on seq to avoid
   * dispatching duplicates. Best-effort: failures are swallowed (the next reconnect retries).
   *
   * Every reconnect with watermarks arms the same per-session hold (live frames for those sessions
   * park behind it, and each session's barrier resolves when its window lands). What differs is how
   * the windows are ASKED for: a backend whose earlier ready frame advertised `resumed_handshake`
   * gets the fold — the client's first frame carries the watermarks and the ONE answer carries every
   * window — so the per-session requests wait for that ready frame instead of racing it. Any other
   * backend (an older one, a transport with no session authority, a harness that sends no ready at
   * all) keeps the fire-and-forget fan-out from socket open.
   */
  startReplay() {
    const generation = this.armReplayHold();
    if (generation === null) {
      return;
    }
    if (this.helloBackendUrl !== null && this.helloBackendUrl === this.dialedUrl) {
      this.deferredReplay = generation;
      this.deferredReplayTimer = setTimeout(() => {
        this.deferredReplayTimer = null;
        this.fanOutDeferredReplay();
      }, REPLAY_REQUEST_TIMEOUT_MS);
      return;
    }
    this.fetchHeldSessions(generation);
  }
  /**
   * Arm the per-session hold. Returns the replay generation the hold belongs to, or null when there
   * is nothing to replay (replay off, no watermarks to resume from, or a hold already installed).
   */
  armReplayHold() {
    if (!this.options.replay || this.replayHold || this.lastSeenSeq.size === 0) {
      return null;
    }
    const generation = ++this.replayGeneration;
    const hold = /* @__PURE__ */ new Map();
    for (const [sid] of this.lastSeenSeq) {
      let resolve;
      const promise = new Promise((settle) => {
        resolve = settle;
      });
      hold.set(sid, { events: [], promise, resolve });
    }
    this.replayHold = hold;
    return generation;
  }
  /** Fan out one `session.events.since` per held session: the reconnect replay without the fold. */
  fetchHeldSessions(generation) {
    for (const sid of [...this.replayHold?.keys() ?? []]) {
      void this.fetchSessionReplay(sid, this.lastSeenSeq.get(sid) ?? 0, generation);
    }
  }
  clearDeferredReplayTimer() {
    if (this.deferredReplayTimer !== null) {
      clearTimeout(this.deferredReplayTimer);
      this.deferredReplayTimer = null;
    }
  }
  /**
   * A reconnect was armed for the fold but it will not happen — the backend answered `client.hello`
   * with an error, its ready frame did not advertise the fold after all, or no ready came in time.
   * Ask the SAME socket one session at a time; never redial.
   */
  fanOutDeferredReplay() {
    const generation = this.deferredReplay;
    this.deferredReplay = null;
    this.clearDeferredReplayTimer();
    if (generation !== null && this.replayGeneration === generation) {
      this.fetchHeldSessions(generation);
    }
  }
  /**
   * Optional profile routing hook for subclasses that multiplex sibling profiles onto one socket.
   * Return `undefined` for the launch profile, a non-empty profile name to route this watermark
   * to that sibling, or `null` when the cursor's owner cannot be resolved (omit it from the fold
   * rather than sending it to the launch profile).
   */
  resolveHelloReplayProfile(_sessionId, _epoch) {
    return void 0;
  }
  /**
   * The folded handshake's params: this client's capabilities and, when this generation's replay
   * waits for the fold, the held sessions' watermarks and the per-session epochs it holds — the
   * qualifier the per-session `session.events.since` sends as `replay_epoch`. A generation whose
   * replay already fanned out at open (or has none) sends no watermarks, so nothing is replayed twice.
   */
  helloParams() {
    const held = this.deferredReplay !== null && this.deferredReplay === this.replayGeneration ? this.replayHold : null;
    const watermarks = {};
    const epochs = {};
    const sessionProfiles = {};
    for (const sid of held?.keys() ?? []) {
      const epoch = this.replayEpochBySession.get(sid);
      const profile = this.resolveHelloReplayProfile(sid, epoch);
      if (profile === null) {
        continue;
      }
      watermarks[sid] = this.lastSeenSeq.get(sid) ?? 0;
      if (epoch) {
        epochs[sid] = epoch;
      }
      if (typeof profile === "string" && profile.length > 0) {
        sessionProfiles[sid] = profile;
      }
    }
    const client = this.clientIdentitySync();
    return {
      capabilities: { server_requests: true, ...client ? { client } : {} },
      watermarks,
      ...this.replayEpoch ? { replay_epoch: this.replayEpoch } : {},
      ...Object.keys(epochs).length > 0 ? { session_epochs: epochs } : {},
      ...Object.keys(sessionProfiles).length > 0 ? { session_profiles: sessionProfiles } : {}
    };
  }
  /**
   * Apply the folded answer: every session's window through the SAME path the per-session replay
   * uses (epoch rules, truncated skip, seq-gated dispatch), then release whatever is still parked.
   * A held session the answer carries no window for still releases its barrier, so a reader never
   * waits on a window that will not come.
   */
  applyHelloFold(result) {
    const generation = this.deferredReplay;
    this.deferredReplay = null;
    this.clearDeferredReplayTimer();
    if (generation === null || this.replayGeneration !== generation) {
      return;
    }
    const windows = Array.isArray(result.per_session_replay) ? result.per_session_replay : [];
    let firstError;
    let hasError = false;
    try {
      for (const entry of windows) {
        if (this.replayGeneration !== generation) {
          return;
        }
        const window2 = entry ?? {};
        const sid = typeof window2.session_id === "string" ? window2.session_id : "";
        if (sid && this.replayHold?.has(sid)) {
          try {
            this.applyReplayWindow(sid, window2, generation);
          } catch (error) {
            if (!hasError) {
              firstError = error;
              hasError = true;
            }
          }
        }
      }
    } finally {
      for (const sid of [...this.replayHold?.keys() ?? []]) {
        if (this.replayGeneration !== generation) {
          break;
        }
        try {
          this.flushReplayHold(sid, generation);
        } catch (error) {
          if (!hasError) {
            firstError = error;
            hasError = true;
          }
        }
      }
    }
    if (hasError) {
      throw firstError;
    }
  }
  /**
   * Apply one session's replay window — the epoch rules, the truncated skip and the seq-gated
   * dispatch every replay path shares. `error` is the owner's per-session refusal when the window
   * could not be answered at all; nothing else in the window is trustworthy then.
   */
  applyReplayWindow(sid, window2, generation) {
    if (window2?.error) {
      if (window2.error === "not_found") {
        this.lastSeenSeq.delete(sid);
        this.replayEpochBySession.delete(sid);
      }
      return;
    }
    if (this.applyReplayEpochs(sid, window2)) {
      return;
    }
    if (window2?.truncated === true) {
      this.skipTruncatedWindow(sid, window2);
      return;
    }
    if (!Array.isArray(window2?.events)) {
      return;
    }
    for (const event of window2.events) {
      if (this.replayGeneration !== generation) {
        return;
      }
      if (event?.type) {
        this.dispatchIfNewer({ ...event, replayed: true });
      }
    }
  }
  async fetchSessionReplay(sid, lastSeen, replayGeneration) {
    if (this.replayGeneration !== replayGeneration) {
      return;
    }
    try {
      const sessionEpochBefore = this.replayEpochBySession.get(sid);
      const result = await this.request(
        "session.events.since",
        { session_id: sid, last_seen: lastSeen, ...sessionEpochBefore ? { replay_epoch: sessionEpochBefore } : {} },
        REPLAY_REQUEST_TIMEOUT_MS
      );
      if (this.replayGeneration !== replayGeneration) {
        return;
      }
      this.applyReplayWindow(sid, result, replayGeneration);
    } catch (error) {
      if (this.replayGeneration === replayGeneration && replaySessionGone(error)) {
        this.lastSeenSeq.delete(sid);
        this.replayEpochBySession.delete(sid);
      }
    } finally {
      if (this.replayGeneration === replayGeneration) {
        this.flushReplayHold(sid, replayGeneration);
      }
    }
  }
  /** Adopt the replay answer's epoch identity; true when the window must not be dispatched. */
  applyReplayEpochs(sid, result) {
    const epoch = result?.epoch;
    const sessionEpoch = result?.replay_epoch;
    if (result?.snapshot_required === true) {
      this.lastSeenSeq.delete(sid);
      this.replayEpochBySession.delete(sid);
      this.dispatchEvent({ type: "session.replay_gap", session_id: sid, payload: { replay_epoch: sessionEpoch, latest_seq: result.latest_seq } });
      return true;
    }
    if (typeof sessionEpoch === "string" && sessionEpoch) {
      if (this.adoptSessionReplayEpoch(sid, sessionEpoch)) {
        return true;
      }
    } else if (typeof epoch === "string" && epoch && this.replayEpoch && epoch !== this.replayEpoch) {
      this.adoptReplayEpoch(epoch);
      return true;
    } else if (typeof epoch === "string" && epoch && !this.replayEpoch) {
      this.replayEpoch = epoch;
    }
    return false;
  }
  /** Advance the watermark past a truncated replay window without dispatching any of it. */
  skipTruncatedWindow(sid, result) {
    const seqs = (Array.isArray(result.events) ? result.events : []).map((event) => event?.seq);
    const head = Math.max(
      this.lastSeenSeq.get(sid) ?? 0,
      ...[result.latest_seq, ...seqs].filter((seq) => typeof seq === "number" && Number.isFinite(seq))
    );
    this.advanceCursor(sid, head);
  }
  /**
   * Dispatch an event only when its seq advances the session watermark.
   * Seq-less events always dispatch (no ordering contract to violate).
   */
  dispatchIfNewer(event) {
    const sid = event.session_id;
    const seq = event.seq;
    if (sid) {
      this.adoptSessionReplayEpoch(sid, event.replay_epoch);
    }
    if (sid && typeof seq === "number" && Number.isFinite(seq)) {
      const prev = this.lastSeenSeq.get(sid) ?? 0;
      if (seq <= prev) {
        return;
      }
      this.advanceCursor(sid, seq);
    }
    this.dispatchEvent(event);
  }
  /**
   * Record the server's replay epoch; on change (backend restart) the old
   * seq watermarks describe a numbering that no longer exists — clear them
   * so the next reconnect doesn't silently believe it missed nothing.
   */
  adoptReplayEpoch(epoch) {
    if (this.replayEpoch === epoch) {
      return;
    }
    const changed = this.replayEpoch !== null;
    this.replayEpoch = epoch;
    if (changed) {
      for (const sid of this.lastSeenSeq.keys()) {
        if (!this.replayEpochBySession.has(sid)) {
          this.lastSeenSeq.delete(sid);
        }
      }
      const hold = this.cancelReplay(true);
      const generation = this.replayGeneration;
      for (const replay of hold?.values() ?? []) {
        for (const event of replay.events) {
          if (this.replayGeneration !== generation) {
            return;
          }
          this.dispatchIfNewer({ ...event, replayed: true });
        }
      }
    }
  }
  /** Release frames parked during a replay fetch, seq-gated against dupes. */
  flushReplayHold(sid, generation) {
    const replay = this.replayHold?.get(sid);
    if (!replay) {
      return;
    }
    try {
      while (this.replayGeneration === generation && replay.events.length) {
        this.dispatchIfNewer({ ...replay.events.shift(), replayed: true });
      }
    } finally {
      if (this.replayGeneration === generation) {
        this.replayHold?.delete(sid);
        if (this.replayHold?.size === 0) {
          this.replayHold = null;
        }
        replay.resolve(true);
      }
    }
  }
  /** Returns true when an established session numbering has changed. */
  adoptSessionReplayEpoch(sid, epoch) {
    if (typeof epoch !== "string" || !epoch) {
      return false;
    }
    const previous = this.replayEpochBySession.get(sid);
    const changed = previous !== void 0 && previous !== epoch;
    if (changed) {
      this.lastSeenSeq.delete(sid);
    }
    this.replayEpochBySession.set(sid, epoch);
    return changed;
  }
  cancelReplay(readsMayProceed) {
    const hold = this.replayHold;
    this.replayGeneration += 1;
    this.replayHold = null;
    this.deferredReplay = null;
    this.clearDeferredReplayTimer();
    for (const replay of hold?.values() ?? []) {
      replay.resolve(readsMayProceed);
    }
    return hold;
  }
  /** Forget the current socket generation, fail its calls, and go 'closed'. */
  dropSocket(error) {
    this.cancelReplay(false);
    this.socket = null;
    this.channel.detach(error);
    this.setState("closed");
  }
  dispatchEvent(event) {
    this.events.dispatch(this.replayEpoch ? { ...event, replayEpoch: this.replayEpoch } : event);
  }
  setState(state) {
    if (this.state === state) {
      return;
    }
    this.state = state;
    for (const handler of this.stateHandlers) {
      handler(state);
    }
  }
};
