window.__ModuleLoader__.load({
	id: "dsh-agyswarmplus",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
		Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
		let react_jsx_runtime = require("react/jsx-runtime");
		let react = require("react");
		let react_dom = require("react-dom");
		// src/client/format.ts
		/** Small locale-aware display formatters for the Swarm UI. */
		const pad = (value) => String(value).padStart(2, "0");
		/** HH:mm in local time. */
		function formatClock(epochMs) {
			if (!Number.isFinite(epochMs) || epochMs <= 0) return "--:--";
			const date = new Date(epochMs);
			return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
		}
		/** Local calendar day key (YYYY-MM-DD) used for cross-day separators. */
		function dayKey(epochMs) {
			const date = new Date(epochMs);
			return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
		}
		/** Human day heading, e.g. `12月16日` / `Dec 16`. */
		function formatDay(epochMs, locale) {
			try {
				return new Intl.DateTimeFormat(locale.startsWith("zh") ? "zh-CN" : "en-US", {
					month: "short",
					day: "numeric"
				}).format(new Date(epochMs));
			} catch {
				const date = new Date(epochMs);
				return `${date.getMonth() + 1}/${date.getDate()}`;
			}
		}
		/** Compact duration: 0s, 42s, 3m 05s, 1h 02m. */
		function formatDuration(ms) {
			const total = Math.max(0, Math.round(ms / 1e3));
			if (total < 60) return `${total}s`;
			if (total < 3600) {
				const minutes = Math.floor(total / 60);
				const seconds = total % 60;
				return seconds === 0 ? `${minutes}m` : `${minutes}m ${pad(seconds)}s`;
			}
			const hours = Math.floor(total / 3600);
			const minutes = Math.floor(total % 3600 / 60);
			return minutes === 0 ? `${hours}h` : `${hours}h ${pad(minutes)}m`;
		}
		/** Compact relative time: 刚刚 / 12s / 3m / 2h / 1d. */
		function formatRelative(epochMs, now, locale) {
			const delta = Math.max(0, now - epochMs);
			if (delta < 5e3) return locale.startsWith("zh") ? "刚刚" : "just now";
			if (delta < 6e4) return `${Math.round(delta / 1e3)}s`;
			if (delta < 36e5) {
				const minutes = Math.floor(delta / 6e4);
				return locale.startsWith("zh") ? `${minutes} 分钟前` : `${minutes}m ago`;
			}
			if (delta < 864e5) {
				const hours = Math.floor(delta / 36e5);
				return locale.startsWith("zh") ? `${hours} 小时前` : `${hours}h ago`;
			}
			const days = Math.floor(delta / 864e5);
			return locale.startsWith("zh") ? `${days} 天前` : `${days}d ago`;
		}
		/** Time span shown in a grouped message header. */
		function formatSpan(firstMs, lastMs) {
			if (lastMs - firstMs < 6e4) return formatClock(firstMs);
			return `${formatClock(firstMs)}–${formatClock(lastMs)}`;
		}
		/** Short time for a group timestamp in the header: today clock, otherwise day + clock. */
		function formatDateTime(epochMs, locale, now = Date.now()) {
			if (dayKey(epochMs) === dayKey(now)) return formatClock(epochMs);
			return `${formatDay(epochMs, locale)} ${formatClock(epochMs)}`;
		}
		/** Abbreviate an unknown/long model route for compact chips. */
		function shortModel(model) {
			if (model === void 0 || model === "") return void 0;
			return model.replace(/^([^/]+)\//, "").replace(/-dropdown$/u, "");
		}
		// src/shared/protocol.ts
		/**
		* Wire contract shared by the Swarm Host routes and the Web Client.
		*
		* The Host owns swarm records on disk (per profile / workspace / root session /
		* swarm) and exposes them through same-origin read-only JSON routes. The
		* Client renders those records; it never fabricates member, message, task, or
		* screenshot state.
		*
		* Keep this module browser-safe: no Node imports, no runtime dependencies.
		*/
		/** Browser-facing route prefix. */
		const SWARM_API_PREFIX = "/api/dsh-swarm";
		/**
		* Canonical role keys for per-role model settings. Worker `role` labels are
		* mapped onto these keys with {@link roleKeyFor}; unmatched labels use
		* `general`.
		*/
		const SWARM_ROLE_KEYS = [
			"swarm-leader",
			"researcher",
			"implementer",
			"verifier",
			"reviewer",
			"scribe",
			"general"
		];
		/** Whether a value is a plausible provider/model route (catalog membership is checked separately). */
		function isSwarmModelRoute(value) {
			if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
			const record = value;
			if (typeof record.provider !== "string" || typeof record.model !== "string") return false;
			if (record.reasoningEffort !== void 0 && typeof record.reasoningEffort !== "string") return false;
			const provider = record.provider.trim();
			const model = record.model.trim();
			if (record.reasoningEffort !== void 0) {
				const effort = record.reasoningEffort.trim();
				if (effort.length === 0 || effort.length > 128 || /[\u0000-\u001f\u007f]/u.test(effort)) return false;
			}
			return provider.length > 0 && provider.length <= 128 && model.length > 0 && model.length <= 200 && !/[\s\u0000-\u001f\u007f]/u.test(provider) && !/[\u0000-\u001f\u007f]/u.test(model);
		}
		/** Human-readable route label (`provider/model`). */
		function modelRouteLabel(route) {
			return `${route.provider}/${route.model}`;
		}
		/** Human-readable selection label: `provider/model`, with the chosen effort when one is set. */
		function modelSelectionLabel(route) {
			return route.reasoningEffort === void 0 ? modelRouteLabel(route) : `${modelRouteLabel(route)} · ${route.reasoningEffort}`;
		}
		/** Exact provider/model/effort equality (DSH catalog ids are case-sensitive). */
		function sameModelRoute(left, right) {
			if (left === void 0 || right === void 0) return false;
			return left.provider === right.provider && left.model === right.model && left.reasoningEffort === right.reasoningEffort;
		}
		// src/client/data-source.ts
		const EMPTY_STATE = {
			phase: "loading",
			messages: [],
			windowStart: 0,
			windowEnd: 0,
			head: 0,
			revision: 0,
			etag: "",
			offline: false,
			hasEarlier: false,
			loadingEarlier: false
		};
		/** Merge message arrays by seq, incoming entries winning, ascending order. */
		function mergeMessages(existing, incoming) {
			if (incoming.length === 0) return existing.slice();
			const bySeq = /* @__PURE__ */ new Map();
			for (const message of existing) bySeq.set(message.seq, message);
			for (const message of incoming) bySeq.set(message.seq, message);
			return [...bySeq.values()].sort((left, right) => left.seq - right.seq);
		}
		/** Fetch helper with a friendly error message and cancellation pass-through. */
		async function getJson(url, signal) {
			const response = await fetch(url, {
				method: "GET",
				headers: { accept: "application/json" },
				credentials: "same-origin",
				signal
			});
			let body;
			try {
				body = await response.json();
			} catch {
				body = void 0;
			}
			return {
				status: response.status,
				body
			};
		}
		function apiUrl(path, params) {
			const query = new URLSearchParams();
			for (const [key, value] of Object.entries(params)) if (value !== void 0 && value !== "") query.set(key, String(value));
			return `${SWARM_API_PREFIX}/${path}?${query.toString()}`;
		}
		function isAbort(error) {
			return error instanceof DOMException && error.name === "AbortError" || typeof error === "object" && error !== null && "name" in error && error.name === "AbortError";
		}
		/** Extract `error.message` from an API error body, if present. */
		function settingsErrorMessage(body) {
			if (typeof body !== "object" || body === null) return void 0;
			const record = body;
			if (record.ok === true) return void 0;
			const error = record.error;
			if (typeof error !== "object" || error === null) return void 0;
			const message = error.message;
			return typeof message === "string" && message.trim() !== "" ? message : void 0;
		}
		function friendlyHttpStatus(response) {
			const status = `HTTP ${response.status}`;
			return response.statusText.trim() === "" ? status : `${status} ${response.statusText.trim()}`;
		}
		/** One polling store for one session's Swarm. */
		var SwarmSessionStore = class {
			sessionId;
			state = EMPTY_STATE;
			listeners = /* @__PURE__ */ new Set();
			refs = 0;
			timer;
			abort;
			inFlight = false;
			needFull = false;
			visibilityHandler;
			disposed = false;
			constructor(sessionId) {
				this.sessionId = sessionId;
			}
			/** Subscribe to state changes. */
			subscribe = (listener) => {
				this.listeners.add(listener);
				return () => {
					this.listeners.delete(listener);
				};
			};
			/** Current immutable state; stable between changes for useSyncExternalStore. */
			getSnapshot = () => this.state;
			/**
			* Hold this store live. The first holder starts polling and the last release
			* stops timers and cancels the in-flight request.
			*/
			acquire() {
				if (this.disposed) return () => {};
				this.refs += 1;
				if (this.refs === 1) {
					this.visibilityHandler = () => {
						if (typeof document === "undefined") return;
						if (document.visibilityState === "visible") this.pollNow();
						else this.schedule(6e4);
					};
					if (typeof document !== "undefined") document.addEventListener("visibilitychange", this.visibilityHandler);
					this.pollNow();
				}
				let released = false;
				return () => {
					if (released || this.disposed) return;
					released = true;
					this.refs = Math.max(0, this.refs - 1);
					if (this.refs === 0) this.stop();
				};
			}
			/** Stop polling and prevent further updates. Called when the cache drops a store. */
			dispose() {
				if (this.disposed) return;
				this.disposed = true;
				this.stop();
				this.listeners.clear();
			}
			/** Whether any surface currently holds this store. */
			get holderCount() {
				return this.refs;
			}
			/** Force a fresh full snapshot on the next poll. */
			async refresh() {
				this.needFull = true;
				await this.pollNow();
			}
			/** Load the page immediately before the current window. */
			async loadEarlier() {
				if (this.state.loadingEarlier || this.state.phase !== "ready" || this.state.windowStart <= 1) return void 0;
				this.setState({
					...this.state,
					loadingEarlier: true
				});
				try {
					const before = this.state.windowStart;
					const { status, body } = await getJson(apiUrl("history", {
						sessionId: this.sessionId,
						before,
						limit: 100
					}));
					if (status !== 200 || body?.state !== "ready") return void 0;
					const current = this.state;
					const merged = mergeMessages(current.messages, body.messages);
					const firstSeq = merged.length > 0 ? merged[0].seq : current.windowStart;
					this.setState({
						...current,
						messages: merged,
						windowStart: Math.min(current.windowStart || firstSeq, firstSeq),
						hasEarlier: body.hasMore,
						loadingEarlier: false
					});
					return body;
				} catch (error) {
					if (!isAbort(error)) this.setState({
						...this.state,
						loadingEarlier: false,
						error: "history-failed"
					});
					return;
				}
			}
			/**
			* Search the complete board on the Host and merge matched messages into the
			* local window. Matched older messages become addressable in the feed; the
			* Host computes them, so search is not limited to the loaded tail.
			*/
			async search(query, signal) {
				const trimmed = query.trim();
				if (trimmed.length === 0 || this.state.phase !== "ready") return void 0;
				const { status, body } = await getJson(apiUrl("search", {
					sessionId: this.sessionId,
					q: trimmed,
					limit: 100
				}), signal);
				if (status !== 200 || body?.state !== "ready") return void 0;
				const current = this.state;
				if (body.messages.length > 0) {
					const merged = mergeMessages(current.messages, body.messages);
					const firstSeq = merged[0].seq;
					this.setState({
						...current,
						messages: merged,
						windowStart: Math.min(current.windowStart || firstSeq, firstSeq)
					});
				}
				return body;
			}
			/** Merge externally fetched messages (search hits, history around a citation). */
			mergeIncoming(messages) {
				if (messages.length === 0 || this.state.phase !== "ready") return;
				const current = this.state;
				const merged = mergeMessages(current.messages, messages);
				const firstSeq = merged[0].seq;
				this.setState({
					...current,
					messages: merged,
					windowStart: Math.min(current.windowStart || firstSeq, firstSeq)
				});
			}
			/** Fetch a history page around a target seq and merge it. */
			async ensureSeq(seq) {
				if (this.state.phase !== "ready") return false;
				if (this.state.messages.some((message) => message.seq === seq)) return true;
				try {
					const { status, body } = await getJson(apiUrl("history", {
						sessionId: this.sessionId,
						before: seq + 1,
						limit: 100
					}));
					if (status !== 200 || body?.state !== "ready") return false;
					this.mergeIncoming(body.messages);
					return this.state.messages.some((message) => message.seq === seq);
				} catch {
					return false;
				}
			}
			/** Fetch all graph metadata for replay over the complete board. */
			async fetchGraph() {
				try {
					const { status, body } = await getJson(apiUrl("graph", { sessionId: this.sessionId }));
					if (status !== 200 || body?.state !== "ready") return void 0;
					return body;
				} catch {
					return;
				}
			}
			/**
			* Load per-role model settings and DSH's own live model catalog for this
			* session. Rejects with the Host's `error.message` on a non-OK / `ok:false`
			* response; abort errors pass through unchanged.
			*/
			async loadSettings(signal) {
				return this.settingsRequest("GET", void 0, signal);
			}
			/**
			* Persist the role -> DSH model mapping. The Host validates every route
			* against DSH's current catalog before writing; errors reject with the
			* Host's message.
			*/
			async control(swarmId, member, action, instructions) {
				const response = await fetch(apiUrl("control", { sessionId: this.sessionId }), {
					method: "POST",
					credentials: "same-origin",
					headers: {
						"content-type": "application/json",
						"x-dsh-swarm-action": "control"
					},
					body: JSON.stringify({
						swarmId,
						member,
						action,
						instructions
					})
				});
				if (!response.ok) throw new Error(settingsErrorMessage(await response.json()) ?? friendlyHttpStatus(response));
				this.refresh();
			}
			async saveSettings(roles, options) {
				return this.settingsRequest("PUT", roles, void 0, options);
			}
			async settingsRequest(method, roles, signal, options) {
				const headers = { accept: "application/json" };
				let body;
				if (method === "PUT") {
					headers["content-type"] = "application/json";
					headers["x-dsh-swarm-action"] = "save-settings";
					body = JSON.stringify({
						...options,
						roles: roles ?? {}
					});
				}
				let response;
				try {
					response = await fetch(apiUrl("settings", { sessionId: this.sessionId }), {
						method,
						headers,
						credentials: "same-origin",
						...body === void 0 ? {} : { body },
						...signal === void 0 ? {} : { signal }
					});
				} catch (error) {
					if (isAbort(error)) throw error;
					const reason = error instanceof Error && error.message !== "" ? error.message : "network error";
					throw new Error(`dsh-agyswarmplus: settings request failed: ${reason}`);
				}
				let payload;
				try {
					payload = await response.json();
				} catch (error) {
					if (isAbort(error)) throw error;
					payload = void 0;
				}
				const apiMessage = settingsErrorMessage(payload);
				const ok = typeof payload === "object" && payload !== null && payload.ok === true;
				if (!response.ok || !ok) throw new Error(apiMessage ?? `dsh-agyswarmplus: settings request failed (${friendlyHttpStatus(response)})`);
				return payload;
			}
			setState(next) {
				if (this.disposed) return;
				this.state = next;
				for (const listener of [...this.listeners]) listener();
			}
			stop() {
				if (this.timer !== void 0) {
					clearTimeout(this.timer);
					this.timer = void 0;
				}
				this.abort?.abort();
				this.abort = void 0;
				this.inFlight = false;
				if (this.visibilityHandler !== void 0 && typeof document !== "undefined") {
					document.removeEventListener("visibilitychange", this.visibilityHandler);
					this.visibilityHandler = void 0;
				}
			}
			schedule(delay) {
				if (this.disposed || this.refs === 0) return;
				if (this.timer !== void 0) clearTimeout(this.timer);
				this.timer = setTimeout(() => {
					this.timer = void 0;
					this.pollNow();
				}, delay);
			}
			nextDelay() {
				if (typeof document !== "undefined" && document.visibilityState === "hidden") return 6e4;
				if (this.state.phase === "ready") return this.state.offline ? 2e3 : 1e3;
				if (this.state.phase === "no-swarm") return 1500;
				if (this.state.phase === "forbidden") return 5e3;
				return 2e3;
			}
			async pollNow() {
				if (this.disposed || this.refs === 0 || this.inFlight) return;
				if (this.timer !== void 0) {
					clearTimeout(this.timer);
					this.timer = void 0;
				}
				this.inFlight = true;
				const controller = new AbortController();
				this.abort = controller;
				const useDelta = !this.needFull && this.state.phase === "ready" && this.state.etag !== "" && this.state.head > 0;
				this.needFull = false;
				try {
					const { status, body } = await getJson(apiUrl("snapshot", {
						sessionId: this.sessionId,
						...useDelta ? {
							etag: this.state.etag,
							since: this.state.head
						} : {}
					}), controller.signal);
					if (this.disposed) return;
					if (status === 403 || body !== void 0 && body.state === "forbidden") {
						this.setState({
							...EMPTY_STATE,
							phase: "forbidden",
							error: body?.message ?? "forbidden",
							lastUpdatedAt: Date.now()
						});
						return;
					}
					if (status !== 200 || body === void 0) throw new Error(`http-${status}`);
					this.applySnapshot(body);
				} catch (error) {
					if (this.disposed || isAbort(error)) return;
					const current = this.state;
					const offline = current.core !== void 0 && current.phase === "ready";
					this.setState({
						...current,
						phase: offline ? "ready" : "offline",
						offline: true,
						error: error instanceof Error ? error.message : "network"
					});
				} finally {
					if (!this.disposed) {
						this.inFlight = false;
						if (this.abort === controller) this.abort = void 0;
						if (this.refs > 0) this.schedule(this.nextDelay());
					}
				}
			}
			applySnapshot(response) {
				if (response.state === "no-swarm") {
					this.setState({
						...EMPTY_STATE,
						phase: "no-swarm",
						lastUpdatedAt: Date.now()
					});
					return;
				}
				if (response.state === "forbidden") {
					this.setState({
						...EMPTY_STATE,
						phase: "forbidden",
						error: response.message,
						lastUpdatedAt: Date.now()
					});
					return;
				}
				if (response.state === "unchanged") {
					const current = this.state;
					if (!current.offline && current.error === void 0) return;
					this.setState({
						...current,
						offline: false,
						error: void 0,
						lastUpdatedAt: Date.now()
					});
					return;
				}
				this.applyReady(response);
			}
			applyReady(response) {
				const { mode, messages: incoming, fromSeq, toSeq, ...core } = response;
				const current = this.state;
				const sameSwarm = current.core?.swarmId === core.swarmId && current.core?.rootSessionId === core.rootSessionId;
				let messages;
				let windowStart;
				let windowEnd;
				if (mode === "delta") {
					const expected = current.windowEnd + 1;
					if (current.windowEnd > 0 && incoming.length > 0 && incoming[0].seq !== expected) {
						this.needFull = true;
						return;
					}
					messages = mergeMessages(current.messages, incoming);
					windowStart = current.windowStart > 0 ? current.windowStart : fromSeq;
					windowEnd = incoming.length > 0 ? incoming[incoming.length - 1].seq : current.windowEnd;
					if (windowEnd < core.head) this.needFull = true;
				} else if (sameSwarm && current.windowEnd > 0 && core.head >= current.windowEnd) {
					messages = mergeMessages(current.messages, incoming);
					const first = messages.length > 0 ? messages[0].seq : fromSeq;
					windowStart = Math.min(current.windowStart > 0 ? current.windowStart : fromSeq, fromSeq || first);
					windowEnd = core.head;
				} else {
					messages = incoming.slice();
					windowStart = fromSeq;
					windowEnd = toSeq;
				}
				this.setState({
					phase: "ready",
					core,
					messages,
					windowStart,
					windowEnd,
					head: core.head,
					revision: core.revision,
					etag: core.etag,
					offline: false,
					error: void 0,
					hasEarlier: windowStart > 1,
					loadingEarlier: false,
					lastUpdatedAt: Date.now()
				});
			}
		};
		/** Cache of one store per session; stores are dropped when the last holder leaves. */
		var SwarmDataSource = class {
			stores = /* @__PURE__ */ new Map();
			/** Get or create the store for a session. */
			store(sessionId) {
				let store = this.stores.get(sessionId);
				if (store === void 0) {
					store = new SwarmSessionStore(sessionId);
					this.stores.set(sessionId, store);
				}
				return store;
			}
			/** Acquire a session store and return its store plus release. */
			acquire(sessionId) {
				const store = this.store(sessionId);
				const releaseStore = store.acquire();
				let released = false;
				return {
					store,
					release: () => {
						if (released) return;
						released = true;
						releaseStore();
						if (store.holderCount === 0 && this.stores.get(sessionId) === store) {
							this.stores.delete(sessionId);
							store.dispose();
						}
					}
				};
			}
			/** Expose a session store for tests. */
			peek(sessionId) {
				return this.stores.get(sessionId);
			}
		};
		/** Shared data source owned by the client plugin instance. */
		const swarmData = new SwarmDataSource();
		// src/client/activity.ts
		const EMPTY = [];
		function activityStatus(status) {
			switch (status) {
				case "working":
				case "starting": return "running";
				case "waiting": return "waiting";
				case "done": return "done";
				case "failed": return "failed";
				case "stopped":
				case "removed": return "canceled";
				default: return "inactive";
			}
		}
		function statusText(status, t) {
			switch (status) {
				case "working": return t("status.working");
				case "starting": return t("status.starting");
				case "waiting": return t("status.waiting");
				case "done": return t("status.done");
				case "failed": return t("status.failed");
				case "stopped": return t("status.stopped");
				case "removed": return t("status.removed");
			}
		}
		function weightOf(status) {
			switch (status) {
				case "running":
				case "attention": return 3;
				case "waiting": return 1.5;
				case "failed": return 1;
				case "done":
				case "canceled": return .5;
				default: return 1;
			}
		}
		/** Build activity rows from one client state. Workers only; the coordinator is the current agent. */
		function swarmActivityItems(state, t, openMember) {
			if (state.phase !== "ready" || state.core === void 0) return EMPTY;
			const items = [];
			for (const member of state.core.members) {
				if (member.isCoordinator === true) continue;
				const status = activityStatus(member.status);
				const detailLines = [];
				if (member.task.trim() !== "") detailLines.push(member.task);
				if (member.model !== void 0 && member.model !== "") detailLines.push(`${t("common.model")}: ${shortModel(member.model) ?? member.model}`);
				if (member.unread > 0) detailLines.push(t("members.unread", { n: member.unread }));
				items.push({
					id: member.name,
					status,
					text: member.name,
					...status === "running" || member.lastActiveAt <= 0 ? {} : { time: member.lastActiveAt },
					action: {
						kind: "goto",
						onClick: () => {
							openMember(member.name);
						}
					},
					details: {
						title: `${member.name} · ${member.role}`,
						statusText: statusText(member.status, t),
						description: detailLines
					},
					weight: weightOf(status)
				});
			}
			return items;
		}
		/** Build the observe() object for one session. */
		function createSwarmObservation(options) {
			let cachedState;
			let cachedLocale = -1;
			let cachedItems = EMPTY;
			return {
				getSnapshot: () => {
					const store = swarmData.peek(options.sessionId);
					if (store === void 0) return EMPTY;
					const state = store.getSnapshot();
					const locale = options.localeRevision();
					if (state !== cachedState || locale !== cachedLocale) {
						cachedState = state;
						cachedLocale = locale;
						cachedItems = swarmActivityItems(state, options.t(), options.openMember);
					}
					return cachedItems;
				},
				subscribe: (listener) => {
					const store = swarmData.store(options.sessionId);
					const release = store.acquire();
					const offState = store.subscribe(listener);
					const offLocale = options.subscribeLocale(listener);
					return () => {
						offState();
						offLocale();
						release();
					};
				}
			};
		}
		// src/client/icons.tsx
		function IconBase(props) {
			const size = props.size ?? 16;
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("svg", {
				className: props.className,
				width: size,
				height: size,
				viewBox: "0 0 16 16",
				fill: "none",
				stroke: "currentColor",
				strokeWidth: "1.35",
				strokeLinecap: "round",
				strokeLinejoin: "round",
				"aria-hidden": "true",
				focusable: "false",
				children: props.children
			});
		}
		function IconSearch({ size = 16 }) {
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(IconBase, {
				size,
				children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("circle", {
					cx: "7",
					cy: "7",
					r: "4.2"
				}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", { d: "m10.2 10.2 3.1 3.1" })]
			});
		}
		function IconChevronDown({ size = 16 }) {
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(IconBase, {
				size,
				children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", { d: "m4 6 4 4 4-4" })
			});
		}
		function IconChevronRight({ size = 16 }) {
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(IconBase, {
				size,
				children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", { d: "m6 4 4 4-4 4" })
			});
		}
		function IconPlay({ size = 16 }) {
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(IconBase, {
				size,
				children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", {
					d: "M5 3.7v8.6l8-4.3z",
					fill: "currentColor",
					stroke: "none"
				})
			});
		}
		function IconPause({ size = 16 }) {
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(IconBase, {
				size,
				children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("rect", {
					x: "4",
					y: "3.5",
					width: "2.6",
					height: "9",
					rx: ".8",
					fill: "currentColor",
					stroke: "none"
				}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("rect", {
					x: "9.4",
					y: "3.5",
					width: "2.6",
					height: "9",
					rx: ".8",
					fill: "currentColor",
					stroke: "none"
				})]
			});
		}
		function IconStepBack({ size = 16 }) {
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(IconBase, {
				size,
				children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", { d: "M6 4v8M12 4 7 8l5 4z" })
			});
		}
		function IconStepForward({ size = 16 }) {
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(IconBase, {
				size,
				children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", { d: "M10 4v8M4 4l5 4-5 4z" })
			});
		}
		function IconSkipStart({ size = 16 }) {
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(IconBase, {
				size,
				children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", { d: "M4 4v8M12 4 6 8l6 4z" })
			});
		}
		function IconCopy({ size = 16 }) {
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(IconBase, {
				size,
				children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("rect", {
					x: "5.2",
					y: "5.2",
					width: "7",
					height: "7",
					rx: "1.3"
				}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", { d: "M10.8 5.2V4.4a1 1 0 0 0-1-1H4.4a1 1 0 0 0-1 1v5.4a1 1 0 0 0 1 1h.8" })]
			});
		}
		function IconCheck({ size = 16 }) {
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(IconBase, {
				size,
				children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", { d: "m3.5 8.4 3 3 6-6.2" })
			});
		}
		function IconClose({ size = 16 }) {
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(IconBase, {
				size,
				children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", { d: "m4 4 8 8M12 4l-8 8" })
			});
		}
		function IconRefresh({ size = 16 }) {
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(IconBase, {
				size,
				children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", { d: "M13 8a5 5 0 1 1-1.5-3.5M13 3v2.7h-2.7" })
			});
		}
		function IconExternal({ size = 16 }) {
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(IconBase, {
				size,
				children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", { d: "M7 3.5H4.3a1 1 0 0 0-1 1v7.2a1 1 0 0 0 1 1h7.2a1 1 0 0 0 1-1V9" }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", { d: "M9.6 3.5h2.9v2.9M12.5 3.5 7.3 8.7" })]
			});
		}
		function IconSidebar({ size = 16 }) {
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(IconBase, {
				size,
				children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("rect", {
					x: "2.5",
					y: "2.5",
					width: "11",
					height: "11",
					rx: "1.8"
				}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", { d: "M9.6 2.7v10.6" })]
			});
		}
		/** 16 px Hive/Island glyph: a tiny bee-hex mark for the Session island. */
		function SwarmIslandIcon({ size = 16 }) {
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("svg", {
				width: size,
				height: size,
				viewBox: "0 0 16 16",
				fill: "none",
				"aria-hidden": "true",
				focusable: "false",
				children: [
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", {
						d: "M8 1.4 13.4 4.5v7L8 14.6 2.6 11.5v-7z",
						stroke: "currentColor",
						strokeWidth: "1.15",
						opacity: ".55"
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("ellipse", {
						cx: "8",
						cy: "8.1",
						rx: "3.35",
						ry: "2.25",
						fill: "currentColor",
						opacity: ".9"
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", {
						d: "M6.4 6.5v3.2M8 6.2v3.8M9.6 6.5v3.2",
						stroke: "var(--dsw-alias-bg-base, #fff)",
						strokeWidth: ".9",
						opacity: ".7"
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", {
						d: "M6.2 4.9c.5-1 1.2-1 1.7-.2M9.8 4.9c-.5-1-1.2-1-1.7-.2",
						stroke: "currentColor",
						strokeWidth: "1",
						strokeLinecap: "round"
					})
				]
			});
		}
		// src/client/locales.ts
		/** Chinese and English copy for the Swarm UI. */
		const NS = "swarm";
		const en = {
			"results.title": "Swarm results",
			"results.missing": "This Swarm result is unavailable. Remove the reference or select another result.",
			"app.name": "Swarm",
			"tab.title": "Swarm",
			"mode.chip": "Swarm on · Awaiting assignments",
			"mode.sync": "Swarm · Checking status",
			"mode.offline": "Swarm · Status unavailable",
			"mode.running": "Swarm · {n} running",
			"mode.starting": "Swarm · {n} starting",
			"mode.waiting": "Swarm · {n} waiting",
			"mode.failure": " · {n} failed",
			"mode.finished": "Swarm · Workers finished",
			"mode.stopped": "Swarm · Stopped",
			"mode.chipTitle": "Swarm mode is on. Parallel tasks use Hive role settings. Click to exit.",
			"mode.exitAria": "Leave Swarm mode",
			"mode.exitFailed": "Could not leave Swarm mode",
			"section.activity": "Swarm members",
			"section.launcher": "Swarm hive",
			"action.openHive": "Open Hive",
			"action.openHiveAria": "Open the Swarm hive and board in the right sidebar",
			"action.refresh": "Refresh",
			"action.retry": "Retry",
			"action.close": "Close",
			"action.copy": "Copy",
			"action.copied": "Copied",
			"action.copyFailed": "Copy failed",
			"action.openConversation": "Open child session",
			"action.openAside": "Open in right sidebar",
			"action.openMemberAria": "Open {name} in the main conversation",
			"action.openAsideAria": "Open {name} in a right-sidebar pane",
			"state.live": "Live",
			"state.reconnecting": "Reconnecting",
			"state.completed": "Completed",
			"state.stopped": "Stopped",
			"state.idle": "Idle",
			"state.offline": "Offline",
			"status.working": "Working",
			"status.waiting": "Waiting",
			"status.starting": "Starting",
			"status.done": "Done",
			"status.failed": "Failed",
			"status.stopped": "Stopped",
			"status.removed": "Removed",
			"status.coordinator": "Coordinator",
			"role.coordinator": "Coordinator",
			"role.worker": "Worker",
			"common.all": "All",
			"common.none": "None",
			"common.workers": "workers",
			"common.tasks": "tasks",
			"common.unknown": "Unknown",
			"common.unread": "unread",
			"common.lastActive": "Last active",
			"common.model": "Model",
			"common.role": "Role",
			"common.task": "Task",
			"common.status": "Status",
			"common.session": "Session",
			"hive.counts": "{working} working · {waiting} waiting · latest {time}",
			"hive.noSwarmTitle": "No swarm in this conversation",
			"hive.noSwarmBody": "Ask the lead to call swarm_start to launch real subagent workers. The panel keeps watching for one.",
			"hive.noSwarmHint": "Watching this conversation",
			"hive.loading": "Looking for this conversation’s swarm…",
			"hive.forbiddenTitle": "Cannot read this swarm",
			"hive.forbiddenBody": "This session is not accessible from the current page. Switch back to the conversation that owns the swarm.",
			"hive.offlineTitle": "Swarm connection lost",
			"hive.offlineBody": "Showing the last snapshot. Retrying automatically.",
			"hive.retry": "Retry now",
			"hive.empty": "Nothing here yet",
			"hive.emptyBody": "The swarm has not posted any data for this view.",
			"hive.openInSidebar": "Open Swarm",
			"overview.tab": "Overview",
			"overview.goal": "Goal",
			"overview.phase": "{label} · {index}/{total}",
			"overview.running": "Running",
			"overview.runningCount": "{n} moving",
			"overview.progress": "Progress",
			"overview.tasksDone": "{done} of {total} tasks done",
			"overview.threads": "Threads",
			"overview.team": "The team",
			"overview.coordinator": "Coordinator",
			"overview.allWorkers": "All",
			"overview.noOverview": "No structured plan yet",
			"overview.noOverviewBody": "Post updates on the Board, or have the lead update the plan.",
			"overview.goBoard": "Open Board",
			"overview.screenshots": "Progress screenshots",
			"overview.screenshotAlt": "Swarm screenshot {index}",
			"overview.screenshotNow": "Now",
			"overview.screenshotOf": "{index} / {total}",
			"overview.threadEmpty": "No one is assigned to this thread yet.",
			"overview.threadDone": "Done",
			"overview.threadWorking": "Working",
			"overview.threadWaiting": "Waiting",
			"overview.threadFailed": "Blocked",
			"overview.threadQueued": "Queued",
			"overview.currentLine": "Now",
			"overview.viewMember": "View member",
			"overview.noRunning": "Nothing is running right now",
			"overview.noRunningBody": "Workers are waiting or have finished. Check the Board for their updates.",
			"overview.waitingOn": "Waiting",
			"overview.doneCount": "{n} done",
			"overview.pickWorker": "Filter the overview by worker",
			"board.tab": "Board",
			"board.search": "Search messages",
			"board.searchAria": "Search all board messages",
			"board.searching": "Searching all messages…",
			"board.searchResults": "{n} matches (including older history)",
			"board.searchFailed": "Search failed",
			"board.channels": "Channels",
			"board.allChannels": "All channels",
			"board.senders": "Senders",
			"board.allSenders": "All senders",
			"board.following": "Following",
			"board.paused": "Paused",
			"board.latest": "Latest",
			"board.newMessages": "{n} new",
			"board.loadEarlier": "Load earlier messages",
			"board.loadingEarlier": "Loading earlier…",
			"board.noMessages": "No messages yet",
			"board.noMessagesBody": "Messages posted with swarm_post, worker results, and system notices appear here.",
			"board.noMatches": "No matching messages",
			"board.noMatchesBody": "Try another search or clear the channel/sender filters.",
			"board.clearFilters": "Clear filters",
			"board.unreadDivider": "New messages",
			"board.jumpToSeq": "Jump to message #{seq}",
			"board.messageAria": "{agent} to {to} at {time}, message #{seq}",
			"board.system": "System",
			"board.recipientTo": "to {names}",
			"board.broadcast": "@all",
			"board.shortcuts": "#{seq} · {time}",
			"board.systemStopped": "Swarm stopped",
			"board.copyMessage": "Copy message",
			"members.tab": "Members",
			"members.reopenReview": "Reopen review",
			"members.reworkPrompt": "Describe what to revise and how to verify it",
			"members.search": "Search members",
			"members.coordinator": "Coordinator",
			"members.working": "Working",
			"members.waiting": "Standing by",
			"members.done": "Done",
			"members.other": "Stopped / failed",
			"members.empty": "No members match",
			"members.emptyBody": "Try another search.",
			"members.noMembers": "No workers have joined yet",
			"members.noMembersBody": "Use swarm_start as the lead to start real subagent workers.",
			"members.openConversation": "Open child session",
			"members.openAside": "Open in sidebar",
			"members.noSession": "No child session recorded yet",
			"members.task": "Task",
			"members.model": "Model",
			"members.unread": "{n} unread",
			"members.you": "You are viewing this session",
			"members.removedToggle": "Stopped / failed ({n})",
			"members.searchAria": "Search swarm members",
			"members.memberAria": "{name}, {role}, {status}, {unread} unread",
			"graph.tab": "Graph",
			"graph.title": "Who mentions whom",
			"graph.legendDirect": "direct mention",
			"graph.legendBroadcast": "via @all",
			"graph.legendUnaddressed": "posted with no mention",
			"graph.legendBadge": "@all post count",
			"graph.hideInactive": "Hide inactive",
			"graph.expandAll": "Expand @all",
			"graph.hideInactiveHint": "Only show members who posted or were mentioned in this replay prefix",
			"graph.expandAllHint": "Draw broadcast edges from @all posts to every other member",
			"graph.evenPacing": "Even pacing",
			"graph.realPacing": "Real-time gaps",
			"graph.speed": "Speed",
			"graph.replayStart": "Jump to start",
			"graph.replayPrev": "Previous message",
			"graph.replayPlay": "Play replay",
			"graph.replayPause": "Pause replay",
			"graph.replayNext": "Next message",
			"graph.replayLive": "Live",
			"graph.replayPosition": "Replay position",
			"graph.postsOver": "{n} messages over {duration}",
			"graph.replayLabel": "{index} of {total} · #{seq} at {time}",
			"graph.currentPost": "Current message",
			"graph.scopePartial": "Replay covers loaded messages #{from}–#{to}; earlier messages are not counted.",
			"graph.scopeAll": "Replay covers all {n} messages in this swarm.",
			"graph.loadFullGraph": "Load full replay data",
			"graph.loadingGraph": "Loading full history…",
			"graph.graphFailed": "Could not load full replay data",
			"graph.noMessages": "No mention data yet",
			"graph.noMessagesBody": "Direct mentions and @all posts will form edges here. The replay bar can step through each message.",
			"graph.unaddressed": "{n} unaddressed",
			"graph.broadcastBadge": "@all {n}",
			"graph.nodeAria": "{name}, {status}, {direct} direct mentions, {broadcast} broadcasts, {unaddressed} unaddressed",
			"graph.edgeTitle": "{from} → {to}: {direct} direct, {broadcast} via @all",
			"graph.edgeDirect": "direct",
			"graph.edgeBroadcast": "broadcast",
			"graph.unaddressedBadge": "unaddressed",
			"graph.hiddenInactiveNote": "{n} inactive members hidden",
			"graph.streamingHint": "Press space to play and ←/→ to step",
			"raw.tab": "Raw",
			"raw.title": "Sanitized diagnostics",
			"raw.events": "Event stream",
			"raw.snapshot": "Snapshot",
			"raw.devDisabled": "Raw diagnostics are disabled. Set devMode: true in the dsh-agyswarmplus plugin config to inspect the sanitized snapshot and event stream.",
			"raw.dataRoot": "Data root",
			"raw.messageCount": "Messages",
			"raw.protocol": "Protocol",
			"raw.empty": "(empty)",
			"raw.note": "This view contains only this swarm’s sanitized records. It never includes credentials, environment variables, other sessions, or full session logs.",
			"settings.tab": "Settings",
			"settings.title": "Per-role models",
			"settings.note": "Choose which DSH model and reasoning effort each worker role uses. Providers, models, and each model’s preset efforts come from DSH’s own model catalog; the plugin keeps no separate provider list.",
			"settings.leadModel": "Lead always uses the current session model: {route}",
			"settings.leadModelUnknown": "Lead always uses the current session model (not detected from DSH).",
			"settings.inheritOption": "Inherit lead model ({route})",
			"settings.inheritOptionNoRoute": "Inherit lead model",
			"settings.effective": "Effective: {route}",
			"settings.effectiveInherit": "Effective: inherits the lead model ({route})",
			"settings.scopeNote": "Settings apply to new sessions. Swarm Leader and workers inherit the current session model unless configured. Ask the lead to switch an existing worker through a new session with a reference to the previous conversation.",
			"settings.roleNote": "Workers are matched to a role by their role label; unmatched labels use General. Lead always uses the current session model.",
			"settings.effortLabel": "Reasoning effort",
			"settings.effortDefault": "Model default",
			"settings.effortDefaultWith": "Default ({effort})",
			"settings.effortInherit": "Follows lead model",
			"settings.effortEffective": "effort {effort}",
			"settings.save": "Save settings",
			"settings.saving": "Saving…",
			"settings.saved": "Settings saved",
			"settings.reset": "Reset changes",
			"settings.inheritAll": "Set all to inherit",
			"settings.dirty": "Unsaved changes",
			"settings.catalogError": "DSH model catalog error",
			"settings.catalogUnavailable": "The DSH model catalog is unavailable, so role models cannot be changed right now.",
			"settings.catalogFailures": "Some DSH providers could not be listed",
			"settings.unavailable": "Currently unavailable",
			"settings.stale": "Saved role models or reasoning efforts are not in the current DSH catalog: {routes}. Pick another model/effort or inherit before saving.",
			"settings.loading": "Loading model settings…",
			"settings.retry": "Retry",
			"settings.loadError": "Could not load model settings",
			"settings.saveFailed": "Could not save settings",
			"settings.updatedAt": "Last saved {time}",
			"settings.role.swarm-leader.title": "Swarm Leader",
			"settings.role.swarm-leader.description": "Assigns roles, launches workers and reviews their output before submitting it to the current session.",
			"settings.role.researcher.title": "Researcher",
			"settings.role.researcher.description": "Balanced · Compare sources and reconcile conflicting evidence.",
			"settings.role.implementer.title": "Implementer",
			"settings.role.implementer.description": "Small model · Follow the lead’s implementation plan. Escalate complex changes.",
			"settings.role.verifier.title": "Verifier",
			"settings.role.verifier.description": "Balanced · Design regression checks and diagnose test failures.",
			"settings.role.reviewer.title": "Reviewer",
			"settings.role.reviewer.description": "Advanced · Spot edge cases and indirect regressions.",
			"settings.role.scribe.title": "Scribe",
			"settings.role.scribe.description": "Small · Organize known facts into notes and summaries.",
			"settings.role.general.title": "General",
			"settings.role.general.description": "Balanced · Handle mixed tasks without a matching role.",
			"time.now": "now"
		};
		const zh = {
			"results.title": "Swarm 成果",
			"results.missing": "该 Swarm 成果已不可用，请移除引用或重新选择。",
			"app.name": "Swarm",
			"tab.title": "Swarm",
			"mode.chip": "Swarm 已开启 · 等待分工",
			"mode.sync": "Swarm · 正在同步",
			"mode.offline": "Swarm · 状态不可用",
			"mode.running": "Swarm · {n} 人运行中",
			"mode.starting": "Swarm · {n} 人启动中",
			"mode.waiting": "Swarm · {n} 人等待中",
			"mode.failure": " · {n} 人失败",
			"mode.finished": "Swarm · 成员已完成",
			"mode.stopped": "Swarm · 已停止",
			"mode.chipTitle": "Swarm 模式已开启。并行任务按 Hive 角色设置分配模型。点击退出。",
			"mode.exitAria": "退出 Swarm 模式",
			"mode.exitFailed": "退出 Swarm 模式失败",
			"section.activity": "Swarm 成员",
			"section.launcher": "Swarm 蜂巢",
			"action.openHive": "打开蜂巢",
			"action.openHiveAria": "在右侧栏打开 Swarm 蜂巢与消息面板",
			"action.refresh": "刷新",
			"action.retry": "重试",
			"action.close": "关闭",
			"action.copy": "复制",
			"action.copied": "已复制",
			"action.copyFailed": "复制失败",
			"action.openConversation": "打开子会话",
			"action.openAside": "在右侧栏打开",
			"action.openMemberAria": "在主对话中打开 {name}",
			"action.openAsideAria": "在右侧栏窗格中打开 {name}",
			"state.live": "Live",
			"state.reconnecting": "重连中",
			"state.completed": "已完成",
			"state.stopped": "已停止",
			"state.idle": "空闲",
			"state.offline": "离线",
			"status.working": "工作中",
			"status.waiting": "待命",
			"status.starting": "启动中",
			"status.done": "已完成",
			"status.failed": "失败",
			"status.stopped": "已停止",
			"status.removed": "已移除",
			"status.coordinator": "协调器",
			"role.coordinator": "协调器",
			"role.worker": "成员",
			"common.all": "全部",
			"common.none": "无",
			"common.workers": "成员",
			"common.tasks": "任务",
			"common.unknown": "未知",
			"common.unread": "未读",
			"common.lastActive": "最后活跃",
			"common.model": "模型",
			"common.role": "角色",
			"common.task": "任务",
			"common.status": "状态",
			"common.session": "会话",
			"hive.counts": "{working} 工作 · {waiting} 等待 · 最新 {time}",
			"hive.noSwarmTitle": "当前会话还没有 Swarm",
			"hive.noSwarmBody": "让 lead 调用 swarm_start 启动真实子智能体成员；面板会继续监听新 Swarm。",
			"hive.noSwarmHint": "正在监听当前会话",
			"hive.loading": "正在查找当前会话的 Swarm…",
			"hive.forbiddenTitle": "无法读取此 Swarm",
			"hive.forbiddenBody": "当前页面无法访问该会话。请切回拥有该 Swarm 的会话。",
			"hive.offlineTitle": "Swarm 连接中断",
			"hive.offlineBody": "正在显示最后一份快照，并自动重试。",
			"hive.retry": "立即重试",
			"hive.empty": "这里还没有内容",
			"hive.emptyBody": "Swarm 尚未为该视图写入数据。",
			"hive.openInSidebar": "打开 Swarm",
			"overview.tab": "概览",
			"overview.goal": "目标",
			"overview.phase": "{label} · {index}/{total}",
			"overview.running": "进行中",
			"overview.runningCount": "{n} 项推进中",
			"overview.progress": "进度",
			"overview.tasksDone": "{done}/{total} 项任务已完成",
			"overview.threads": "任务分组",
			"overview.team": "蜂群成员",
			"overview.coordinator": "协调器",
			"overview.allWorkers": "全部",
			"overview.noOverview": "还没有结构化计划",
			"overview.noOverviewBody": "成员可以在消息板发布进展，或由 lead 更新计划。",
			"overview.goBoard": "查看消息板",
			"overview.screenshots": "进度截图",
			"overview.screenshotAlt": "Swarm 截图 {index}",
			"overview.screenshotNow": "当前",
			"overview.screenshotOf": "{index} / {total}",
			"overview.threadEmpty": "这个分组还没有分配成员。",
			"overview.threadDone": "已完成",
			"overview.threadWorking": "进行中",
			"overview.threadWaiting": "等待中",
			"overview.threadFailed": "受阻",
			"overview.threadQueued": "排队中",
			"overview.currentLine": "当前",
			"overview.viewMember": "查看成员",
			"overview.noRunning": "当前没有正在运行的任务",
			"overview.noRunningBody": "成员可能在等待或已经完成，去消息板看看最新进展。",
			"overview.waitingOn": "等待",
			"overview.doneCount": "{n} 项完成",
			"overview.pickWorker": "按成员筛选概览",
			"board.tab": "消息",
			"board.search": "搜索消息",
			"board.searchAria": "搜索全部消息板消息",
			"board.searching": "正在搜索全部消息…",
			"board.searchResults": "命中 {n} 条（含较早历史）",
			"board.searchFailed": "搜索失败",
			"board.channels": "频道",
			"board.allChannels": "全部频道",
			"board.senders": "发送者",
			"board.allSenders": "全部发送者",
			"board.following": "跟随中",
			"board.paused": "已暂停跟随",
			"board.latest": "最新",
			"board.newMessages": "{n} 条新消息",
			"board.loadEarlier": "加载更早消息",
			"board.loadingEarlier": "正在加载更早消息…",
			"board.noMessages": "还没有消息",
			"board.noMessagesBody": "通过 swarm_post 发布的内容、成员结果和系统通知会出现在这里。",
			"board.noMatches": "没有匹配的消息",
			"board.noMatchesBody": "换一个关键词，或清除频道/发送者筛选。",
			"board.clearFilters": "清除筛选",
			"board.unreadDivider": "新消息",
			"board.jumpToSeq": "跳转到消息 #{seq}",
			"board.messageAria": "{agent} 发给 {to}，{time}，消息 #{seq}",
			"board.system": "系统",
			"board.recipientTo": "发给 {names}",
			"board.broadcast": "@all",
			"board.shortcuts": "#{seq} · {time}",
			"board.systemStopped": "Swarm 已停止",
			"board.copyMessage": "复制消息",
			"members.tab": "成员",
			"members.reopenReview": "重新初审",
			"members.reworkPrompt": "填写返工要求和验收标准",
			"members.search": "搜索成员",
			"members.coordinator": "协调器",
			"members.working": "工作中",
			"members.waiting": "待命",
			"members.done": "已完成",
			"members.other": "已停止 / 失败",
			"members.empty": "没有匹配的成员",
			"members.emptyBody": "换个关键词试试。",
			"members.noMembers": "还没有成员加入",
			"members.noMembersBody": "由 lead 调用 swarm_start 启动真实子智能体成员。",
			"members.openConversation": "打开子会话",
			"members.openAside": "在右侧栏打开",
			"members.noSession": "尚未记录子会话",
			"members.task": "任务",
			"members.model": "模型",
			"members.unread": "{n} 条未读",
			"members.you": "你正在查看此子会话",
			"members.removedToggle": "已停止 / 失败（{n}）",
			"members.searchAria": "搜索 Swarm 成员",
			"members.memberAria": "{name}，{role}，{status}，{unread} 条未读",
			"graph.tab": "关系图",
			"graph.title": "谁 @ 了谁",
			"graph.legendDirect": "直接提及",
			"graph.legendBroadcast": "通过 @all",
			"graph.legendUnaddressed": "发帖未 @ 人",
			"graph.legendBadge": "@all 发帖次数",
			"graph.hideInactive": "隐藏不活跃成员",
			"graph.expandAll": "展开 @all",
			"graph.hideInactiveHint": "只显示到当前回放为止发过帖或被提及的成员",
			"graph.expandAllHint": "把 @all 广播画成发帖人到其他全部成员的边",
			"graph.evenPacing": "等间隔节奏",
			"graph.realPacing": "真实时间间隔",
			"graph.speed": "速度",
			"graph.replayStart": "回到开头",
			"graph.replayPrev": "上一条消息",
			"graph.replayPlay": "播放回放",
			"graph.replayPause": "暂停回放",
			"graph.replayNext": "下一条消息",
			"graph.replayLive": "实时",
			"graph.replayPosition": "回放位置",
			"graph.postsOver": "{n} 条消息，跨度 {duration}",
			"graph.replayLabel": "第 {index}/{total} 条 · #{seq} 于 {time}",
			"graph.currentPost": "当前消息",
			"graph.scopePartial": "回放覆盖已加载的 #{from}–#{to}；更早的消息暂未计入。",
			"graph.scopeAll": "回放覆盖本 Swarm 的全部 {n} 条消息。",
			"graph.loadFullGraph": "加载完整回放数据",
			"graph.loadingGraph": "正在加载完整历史…",
			"graph.graphFailed": "完整回放数据加载失败",
			"graph.noMessages": "还没有提及数据",
			"graph.noMessagesBody": "直接提及与 @all 会在这里形成边；回放条可以逐条回看。",
			"graph.unaddressed": "{n} 条未定向",
			"graph.broadcastBadge": "@all {n}",
			"graph.nodeAria": "{name}，{status}，直接提及 {direct}，广播 {broadcast}，未定向 {unaddressed}",
			"graph.edgeTitle": "{from} → {to}：直接 {direct}，通过 @all {broadcast}",
			"graph.edgeDirect": "直接",
			"graph.edgeBroadcast": "广播",
			"graph.unaddressedBadge": "未定向",
			"graph.hiddenInactiveNote": "已隐藏 {n} 个不活跃成员",
			"graph.streamingHint": "按空格播放，←/→ 逐条步进",
			"raw.tab": "Raw",
			"raw.title": "脱敏诊断",
			"raw.events": "事件流",
			"raw.snapshot": "快照",
			"raw.devDisabled": "Raw 未启用。在 dsh-agyswarmplus 插件配置中设置 devMode: true 后可查看脱敏快照与事件流。",
			"raw.dataRoot": "数据根目录",
			"raw.messageCount": "消息数",
			"raw.protocol": "协议",
			"raw.empty": "（空）",
			"raw.note": "此视图只包含当前 Swarm 的脱敏记录，不包含凭据、环境变量、其他会话或完整会话日志。",
			"settings.tab": "设置",
			"settings.title": "按角色分配模型",
			"settings.note": "为每种成员角色选择使用的 DSH 模型与推理档位。提供商、模型与各模型的预设档位均来自 DSH 自己的模型目录，插件不维护单独的提供商列表。",
			"settings.leadModel": "Lead 始终使用当前会话模型：{route}",
			"settings.leadModelUnknown": "Lead 始终使用当前会话模型（未能从 DSH 读取）。",
			"settings.inheritOption": "继承当前会话模型（{route}）",
			"settings.inheritOptionNoRoute": "继承当前会话模型",
			"settings.effective": "实际生效：{route}",
			"settings.effectiveInherit": "实际生效：继承 Lead 模型（{route}）",
			"settings.scopeNote": "设置对新会话生效。团队负责人和执行成员未指定模型时跟随当前会话。换模会新建子会话，引用原对话接手任务。",
			"settings.roleNote": "成员按角色标签匹配到对应角色；无法匹配的角色使用「通用」。",
			"settings.effortLabel": "推理档位",
			"settings.effortDefault": "模型默认",
			"settings.effortDefaultWith": "默认（{effort}）",
			"settings.effortInherit": "跟随当前会话模型",
			"settings.effortEffective": "推理档位 {effort}",
			"settings.save": "保存设置",
			"settings.saving": "保存中…",
			"settings.saved": "设置已保存",
			"settings.reset": "撤销修改",
			"settings.inheritAll": "全部改为继承",
			"settings.dirty": "有未保存的修改",
			"settings.catalogError": "DSH 模型目录异常",
			"settings.catalogUnavailable": "DSH 模型目录当前不可用，暂时无法修改角色模型。",
			"settings.catalogFailures": "部分 DSH 提供商未能列出模型",
			"settings.unavailable": "当前不可用",
			"settings.stale": "已保存的角色模型或推理档位不在当前 DSH 模型目录中：{routes}。请改选模型/档位或改为继承后再保存。",
			"settings.loading": "正在加载模型设置…",
			"settings.retry": "重试",
			"settings.loadError": "模型设置加载失败",
			"settings.saveFailed": "设置保存失败",
			"settings.updatedAt": "上次保存：{time}",
			"settings.role.swarm-leader.title": "团队负责人 · Swarm Leader",
			"settings.role.swarm-leader.description": "独立子会话，负责分配角色、启动成员和初审，提交当前会话终审。",
			"settings.role.researcher.title": "调研员",
			"settings.role.researcher.description": "建议均衡模型，适合交叉核对资料、分析矛盾信息。",
			"settings.role.implementer.title": "实现者",
			"settings.role.implementer.description": "按 Leader 的明确步骤执行可用小参数模型，复杂跨模块改动再升级。",
			"settings.role.verifier.title": "验证者",
			"settings.role.verifier.description": "建议均衡模型，适合设计回归用例、定位失败原因。",
			"settings.role.reviewer.title": "审查者",
			"settings.role.reviewer.description": "建议高阶模型，适合审查边界条件、识别隐蔽回归。",
			"settings.role.scribe.title": "记录者",
			"settings.role.scribe.description": "建议小参数模型，适合整理已确认的结论、编写摘要。",
			"settings.role.general.title": "通用",
			"settings.role.general.description": "建议均衡模型，适合处理未匹配专门角色的混合任务。",
			"time.now": "现在"
		};
		// src/client/state.ts
		/** Client wiring helpers: shared session store hooks, opener helpers, and storage keys. */
		/** Hold one session's shared store while a surface is active. */
		function useSwarmSession(sessionId, active = true) {
			const [store, setStore] = (0, react.useState)(() => swarmData.store(sessionId));
			(0, react.useEffect)(() => {
				const next = swarmData.store(sessionId);
				setStore(next);
				if (!active) return void 0;
				return next.acquire();
			}, [sessionId, active]);
			return {
				state: (0, react.useSyncExternalStore)(store.subscribe, store.getSnapshot, store.getSnapshot),
				store
			};
		}
		/** Open (or reveal) the Swarm tab for a session. Returns false when the Sidebar is unavailable. */
		function openSwarmTab(ctx, sessionId, params = {}) {
			const right = ctx.get("sidebarRight");
			if (right === void 0) return false;
			const options = { params: {
				...params,
				sessionId
			} };
			try {
				if (right.mounted?.getSnapshot() === sessionId || typeof right.openTabIn !== "function") right.openTab("swarm", options);
				else right.openTabIn(sessionId, "swarm", options);
				return true;
			} catch {
				try {
					right.openTab("swarm", options);
					return true;
				} catch {
					return false;
				}
			}
		}
		/** DSH checks the immediate parent. Older teams launched workers directly from the root. */
		function memberParentSessionId(core, member) {
			if (member.isCoordinator || member.sessionId === core.rootSessionId) return void 0;
			const leader = core.members.find((m) => m.name === "swarm-leader" && m.role === "swarm-leader");
			return !leader || leader.id === member.id ? core.rootSessionId : leader.sessionId;
		}
		/** Open a member's child conversation in the main view when uiWorkspace is available. */
		function openMemberConversation(ctx, parentSessionId, childSessionId) {
			const workspace = ctx.get("uiWorkspace");
			if (workspace?.openSession === void 0) return false;
			try {
				workspace.openSession({
					parentSessionId,
					childSessionId,
					mode: "continuable"
				});
				return true;
			} catch {
				return false;
			}
		}
		/** Canonical resource address for opening a child conversation in the right Sidebar. */
		function subagentChatAddress(parentSessionId, childSessionId) {
			const query = new URLSearchParams({
				parent: parentSessionId,
				mode: "continuable"
			});
			return `dsh-resource://subagentchat/session/${encodeURIComponent(childSessionId)}?${query}`;
		}
		/** Session-scoped storage keys. */
		function humanCursorKey(swarmId, sessionId) {
			return `dsh-swarm.human.${swarmId}.${sessionId}`;
		}
		const DEBUG_STORAGE_KEY = "dsh-swarm.debug";
		/** Read a non-negative integer from localStorage safely. */
		function readStoredSeq(key) {
			try {
				if (typeof localStorage === "undefined") return void 0;
				const raw = localStorage.getItem(key);
				if (raw === null) return void 0;
				const value = Number(raw);
				return Number.isFinite(value) && value >= 0 ? Math.floor(value) : void 0;
			} catch {
				return;
			}
		}
		/** Write a non-negative integer to localStorage safely. */
		function writeStoredSeq(key, value) {
			try {
				if (typeof localStorage === "undefined") return;
				localStorage.setItem(key, String(Math.max(0, Math.floor(value))));
			} catch {}
		}
		/** Whether the local debug affordance (Raw tab) is on. */
		function debugFlagEnabled() {
			try {
				if (typeof localStorage === "undefined") return false;
				return localStorage.getItem(DEBUG_STORAGE_KEY) === "1";
			} catch {
				return false;
			}
		}
		// src/client/results.ts
		const name = "swarm-results";
		async function load(params, signal) {
			const response = await fetch(`${SWARM_API_PREFIX}/results?${new URLSearchParams(params)}`, {
				signal,
				credentials: "same-origin",
				headers: { accept: "application/json" }
			});
			if (!response.ok) return void 0;
			return await response.json();
		}
		/** The draft holds a stable team identifier. Only send-time serialization reads the report. */
		function resultSource(t) {
			const label = (ref) => `${t("results.title")} · ${JSON.parse(ref).title}`;
			return {
				trigger: "@",
				name,
				order: -1,
				showGroupTitle: false,
				async candidates({ sessionId }, { query, signal, quoted }) {
					if (quoted) return [];
					return ((await load({
						sessionId,
						q: query.replace(/^(?:swarm(?:\s*(?:成果|results))?|成果)[:：]?\s*/i, "")
					}, signal))?.items ?? []).slice(0, query ? 20 : 3).map(({ swarmId, title, goal, updatedAt }) => ({
						name: title,
						icon: "session",
						section: t("results.title"),
						description: goal,
						hint: new Date(updatedAt).toLocaleString(),
						value: JSON.stringify({
							sessionId,
							swarmId,
							title
						})
					}));
				},
				onPick({ candidate }) {
					const ref = candidate.value;
					if (!ref) return;
					return { insert: {
						source: name,
						ref,
						label: label(ref),
						appearance: "session",
						clipboardText: label(ref)
					} };
				},
				codec: {
					clipboardText: label,
					async serialize(ref, signal) {
						const { sessionId, swarmId } = JSON.parse(ref);
						const data = await load({
							sessionId,
							swarmId
						}, signal);
						if (!data?.text) throw new Error(t("results.missing"));
						return data.text;
					}
				}
			};
		}
		// \0dsh-css:src/client/SwarmLauncher.module.css.mjs
		const css$10 = ".swarm-SwarmLauncher-module_row{--launcher-secondary:var(--dsw-alias-label-secondary,currentColor);width:100%;color:var(--dsw-alias-label-primary,inherit);text-align:left;cursor:pointer;background:0 0;border:none;border-radius:8px;align-items:center;gap:9px;padding:7px 8px;font-family:inherit;display:flex}.swarm-SwarmLauncher-module_row:hover{background:color-mix(in srgb, currentColor 6%, transparent)}.swarm-SwarmLauncher-module_row:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary,currentColor);outline-offset:1px}.swarm-SwarmLauncher-module_icon{color:var(--launcher-secondary);flex:none;justify-content:center;align-items:center;display:inline-flex;position:relative}.swarm-SwarmLauncher-module_activeDot{background:var(--dsw-alias-label-tertiary,currentColor);border-radius:50%;width:5px;height:5px;position:absolute;bottom:-1px;right:-1px}.swarm-SwarmLauncher-module_activeDot[data-active]{background:var(--dsw-alias-state-success-primary,#63984f);box-shadow:0 0 0 2px var(--dsw-alias-bg-base,transparent)}.swarm-SwarmLauncher-module_content{flex-direction:column;flex:1;gap:1px;min-width:0;display:flex}.swarm-SwarmLauncher-module_title{color:var(--dsw-alias-label-primary,inherit);font-size:13px;font-weight:550;line-height:18px}.swarm-SwarmLauncher-module_row .swarm-SwarmLauncher-module_detail{color:var(--launcher-secondary);font-variant-numeric:tabular-nums;white-space:nowrap;text-overflow:ellipsis;font-size:12px;line-height:17px;overflow:hidden}.swarm-SwarmLauncher-module_row .swarm-SwarmLauncher-module_trailing{color:var(--launcher-secondary);flex:none;align-items:center;gap:4px;display:inline-flex}.swarm-SwarmLauncher-module_badge{box-sizing:border-box;min-width:20px;color:var(--dsw-alias-label-primary,inherit);background:color-mix(in srgb, currentColor 12%, transparent);text-align:center;font-variant-numeric:tabular-nums;border-radius:999px;justify-content:center;align-items:center;padding:0 6px;font-size:12px;font-weight:600;line-height:18px;display:inline-flex}@media (prefers-reduced-motion:reduce){.swarm-SwarmLauncher-module_row{transition:none}}";
		const tagId$10 = "dsh-agyswarmplus/SwarmLauncher.module.css";
		if (typeof document !== "undefined") {
			const selector = "style[data-plugin-css=" + JSON.stringify(tagId$10) + "]";
			let tag = document.querySelector(selector);
			if (tag === null) {
				tag = document.createElement("style");
				tag.dataset.plugin = "dsh-agyswarmplus";
				tag.dataset.pluginCss = tagId$10;
				document.head.appendChild(tag);
			}
			if (tag.textContent !== css$10) tag.textContent = css$10;
		}
		var SwarmLauncher_module_css_default = {
			"activeDot": "swarm-SwarmLauncher-module_activeDot",
			"badge": "swarm-SwarmLauncher-module_badge",
			"content": "swarm-SwarmLauncher-module_content",
			"detail": "swarm-SwarmLauncher-module_detail",
			"icon": "swarm-SwarmLauncher-module_icon",
			"row": "swarm-SwarmLauncher-module_row",
			"title": "swarm-SwarmLauncher-module_title",
			"trailing": "swarm-SwarmLauncher-module_trailing"
		};
		// src/client/SwarmLauncher.tsx
		/** Launcher row; always present so the Hive is discoverable before a swarm starts. */
		function SwarmLauncher({ sessionId, t, openSwarm, dismissOverlay }) {
			const { state } = useSwarmSession(sessionId, true);
			const translate = t;
			const core = state.core;
			const counts = core?.summary.counts;
			const active = counts?.active ?? 0;
			const latestAt = core === void 0 ? 0 : core.summary.latestMessageAt ?? core.summary.latestAt ?? core.updatedAt;
			const detail = core !== void 0 ? state.offline ? translate("state.reconnecting") : translate("hive.counts", {
				working: (counts?.working ?? 0) + (counts?.starting ?? 0),
				waiting: counts?.waiting ?? 0,
				time: latestAt > 0 ? formatClock(latestAt) : "--:--"
			}) : state.phase === "forbidden" ? translate("hive.forbiddenTitle") : translate("hive.noSwarmHint");
			const open = () => {
				const hasOverview = core !== void 0 && (core.plan.threads.length > 0 || core.plan.goal.line.trim() !== "" || core.plan.goal.title.trim() !== "");
				if (openSwarm(core === void 0 ? {} : { tab: hasOverview ? "overview" : "board" })) dismissOverlay();
			};
			const aria = translate("action.openHiveAria");
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("button", {
				type: "button",
				className: SwarmLauncher_module_css_default.row,
				"data-session-panel-row": "",
				"data-swarm-launcher": "",
				onClick: open,
				"aria-label": `${translate("section.launcher")}: ${detail}`,
				title: aria,
				children: [
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
						className: SwarmLauncher_module_css_default.icon,
						"data-row-part": "icon",
						"aria-hidden": "true",
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(SwarmIslandIcon, { size: 16 }), (active > 0 || state.phase === "ready") && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
							className: SwarmLauncher_module_css_default.activeDot,
							"data-active": active > 0 ? "" : void 0
						})]
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
						className: SwarmLauncher_module_css_default.content,
						"data-row-part": "content",
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
							className: SwarmLauncher_module_css_default.title,
							children: translate("action.openHive")
						}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
							className: SwarmLauncher_module_css_default.detail,
							"data-row-part": "detail",
							children: detail
						})]
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
						className: SwarmLauncher_module_css_default.trailing,
						"data-row-part": "trailing",
						children: [active > 0 && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
							className: SwarmLauncher_module_css_default.badge,
							children: active
						}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(IconChevronRight, { size: 14 })]
					})
				]
			});
		}
		// src/client/mode-source.ts
		/**
		* Browser fetch helper for the session's durable Swarm mode state.
		*
		* The composer chip polls this read-only endpoint and refreshes immediately
		* after the `/swarm` command runs in this browser. A failed request keeps the
		* last known state and never invents an active mode.
		*/
		/** Build the same-origin `/mode` route URL for one session. */
		function swarmModeUrl(sessionId) {
			return `${SWARM_API_PREFIX}/mode?${new URLSearchParams({ sessionId }).toString()}`;
		}
		/**
		* Read the current mode flags for one session.
		* @param sessionId - viewed session id.
		* @param signal - optional cancellation for unmount.
		* @returns the flags, or undefined when the host route is unavailable.
		*/
		async function fetchSwarmMode(sessionId, signal) {
			try {
				const response = await fetch(swarmModeUrl(sessionId), {
					method: "GET",
					headers: { accept: "application/json" },
					credentials: "same-origin",
					...signal === void 0 ? {} : { signal }
				});
				if (!response.ok) return void 0;
				const body = await response.json();
				if (body === null || typeof body !== "object" || body.ok !== true) return void 0;
				return {
					active: body.active === true,
					entered: body.entered === true,
					...typeof body.updatedAt === "number" ? { updatedAt: body.updatedAt } : {}
				};
			} catch {
				return;
			}
		}
		// \0dsh-css:src/client/SwarmModeIndicator.module.css.mjs
		const css$9 = ".swarm-SwarmModeIndicator-module_wrap{align-items:center;gap:6px;min-width:0;display:inline-flex}.swarm-SwarmModeIndicator-module_chip{border-radius:var(--dsw-radius-sm);background:var(--dsw-alias-state-business-tertiary);min-width:34px;height:28px;color:var(--dsw-alias-state-business-primary);white-space:nowrap;cursor:pointer;border:none;align-items:center;gap:4px;padding:0 8px;font-family:inherit;font-size:13px;font-weight:500;line-height:20px;display:inline-flex}@media (hover:hover){.swarm-SwarmModeIndicator-module_chip:hover:not(:disabled){background:color-mix(in srgb, var(--dsw-alias-state-business-tertiary), var(--dsw-alias-state-business-primary) 6%)}}.swarm-SwarmModeIndicator-module_chip:focus-visible{outline:var(--dsw-focus-ring-width) solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary));outline-offset:2px}.swarm-SwarmModeIndicator-module_chip:disabled{opacity:.6;cursor:default}.swarm-SwarmModeIndicator-module_label{text-overflow:ellipsis;min-width:0;overflow:hidden}.swarm-SwarmModeIndicator-module_glyph{color:currentColor;flex:none;justify-content:center;align-items:center;width:14px;height:14px;display:inline-flex}.swarm-SwarmModeIndicator-module_restGlyph,.swarm-SwarmModeIndicator-module_hoverGlyph{justify-content:center;align-items:center;width:14px;height:14px;display:inline-flex}.swarm-SwarmModeIndicator-module_hoverGlyph,.swarm-SwarmModeIndicator-module_chip:focus-visible .swarm-SwarmModeIndicator-module_restGlyph{display:none}@media (hover:hover){.swarm-SwarmModeIndicator-module_chip:hover:not(:disabled) .swarm-SwarmModeIndicator-module_restGlyph{display:none}}.swarm-SwarmModeIndicator-module_chip:focus-visible .swarm-SwarmModeIndicator-module_hoverGlyph{display:inline-flex}@media (hover:hover){.swarm-SwarmModeIndicator-module_chip:hover:not(:disabled) .swarm-SwarmModeIndicator-module_hoverGlyph{display:inline-flex}}.swarm-SwarmModeIndicator-module_error{color:var(--dsw-alias-state-error-primary);white-space:nowrap;font-size:12px;line-height:18px}";
		const tagId$9 = "dsh-agyswarmplus/SwarmModeIndicator.module.css";
		if (typeof document !== "undefined") {
			const selector = "style[data-plugin-css=" + JSON.stringify(tagId$9) + "]";
			let tag = document.querySelector(selector);
			if (tag === null) {
				tag = document.createElement("style");
				tag.dataset.plugin = "dsh-agyswarmplus";
				tag.dataset.pluginCss = tagId$9;
				document.head.appendChild(tag);
			}
			if (tag.textContent !== css$9) tag.textContent = css$9;
		}
		var SwarmModeIndicator_module_css_default = {
			"chip": "swarm-SwarmModeIndicator-module_chip",
			"error": "swarm-SwarmModeIndicator-module_error",
			"glyph": "swarm-SwarmModeIndicator-module_glyph",
			"hoverGlyph": "swarm-SwarmModeIndicator-module_hoverGlyph",
			"label": "swarm-SwarmModeIndicator-module_label",
			"restGlyph": "swarm-SwarmModeIndicator-module_restGlyph",
			"wrap": "swarm-SwarmModeIndicator-module_wrap"
		};
		// src/client/SwarmModeIndicator.tsx
		/** Composer chip that shows Swarm mode is active and exits through `/swarm off`. */
		/** Polling cadence while the composer is mounted; command events refresh immediately. */
		const POLL_MS = 1500;
		/** Only the run for this activation counts. Host counts exclude the coordinator. */
		function modeRunLabel(t, activatedAt, run) {
			if (!run || activatedAt === void 0 || run.createdAt < activatedAt) return t("mode.chip");
			const c = run.summary.counts;
			const failure = c.failed > 0 ? t("mode.failure", { n: c.failed }) : "";
			if (c.working > 0) return t("mode.running", { n: c.working }) + failure;
			if (c.starting > 0) return t("mode.starting", { n: c.starting }) + failure;
			if (c.waiting > 0) return t("mode.waiting", { n: c.waiting }) + failure;
			if (failure) return t("app.name") + failure;
			if (run.status === "stopped" || c.stopped || c.removed) return t("mode.stopped");
			return c.done > 0 ? t("mode.finished") : t("mode.chip");
		}
		/** Render the active Swarm-mode chip (bee glyph, label, hover close, inline error). */
		function SwarmModeChip({ t, label, leaving = false, error = null, onExit }) {
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
				className: SwarmModeIndicator_module_css_default.wrap,
				"data-swarm-mode": "on",
				children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("button", {
					type: "button",
					className: SwarmModeIndicator_module_css_default.chip,
					"aria-label": t("mode.exitAria"),
					title: t("mode.chipTitle"),
					disabled: leaving,
					onClick: onExit,
					children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
						className: SwarmModeIndicator_module_css_default.glyph,
						"aria-hidden": "true",
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
							className: SwarmModeIndicator_module_css_default.restGlyph,
							children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(SwarmIslandIcon, { size: 14 })
						}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
							className: SwarmModeIndicator_module_css_default.hoverGlyph,
							children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(IconClose, { size: 14 })
						})]
					}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
						className: SwarmModeIndicator_module_css_default.label,
						"aria-live": "polite",
						children: label ?? t("mode.chip")
					})]
				}), error !== null && error !== "" && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
					className: SwarmModeIndicator_module_css_default.error,
					role: "status",
					title: error,
					children: t("mode.exitFailed")
				})]
			});
		}
		/**
		* Render the composer's live status chip for root sessions while
		* Swarm mode is active. Child-session composers never show it; clicking the
		* chip executes `/swarm off` and refreshes from the host route.
		* @param props - slot props, projection hooks, injected verbs, and locale.
		* @returns the chip, an inline exit failure, or null while mode is inactive.
		*/
		function SwarmModeIndicator({ sessionId, useSession, useSessions, exitSwarm, subscribeCommandExecuted, t }) {
			const addressedChild = useSession((snapshot) => snapshot.subagent !== null);
			const listedChild = useSessions((state) => state.byId[sessionId]?.origin === "subagent");
			const isChild = addressedChild || listedChild;
			const [mode, setMode] = (0, react.useState)();
			const generation = (0, react.useRef)(0);
			const [leaving, setLeaving] = (0, react.useState)(false);
			const [error, setError] = (0, react.useState)(null);
			const aliveRef = (0, react.useRef)(true);
			const leavingRef = (0, react.useRef)(false);
			(0, react.useEffect)(() => {
				aliveRef.current = true;
				return () => {
					aliveRef.current = false;
				};
			}, []);
			const refresh = (0, react.useCallback)(async (signal) => {
				const id = ++generation.current;
				const next = await fetchSwarmMode(sessionId, signal);
				if (!aliveRef.current || id !== generation.current || signal?.aborted || !next) return;
				setMode((prev) => !next.active ? void 0 : prev?.sessionId === sessionId && prev.updatedAt === next.updatedAt ? prev : {
					sessionId,
					updatedAt: next.updatedAt
				});
			}, [sessionId]);
			(0, react.useEffect)(() => {
				if (isChild) {
					setMode(void 0);
					return;
				}
				const controller = new AbortController();
				refresh(controller.signal);
				const timer = setInterval(() => {
					refresh();
				}, POLL_MS);
				const unsubscribe = subscribeCommandExecuted(() => {
					refresh();
				});
				const onVisibility = () => {
					if (document.visibilityState === "visible") refresh();
				};
				document.addEventListener("visibilitychange", onVisibility);
				return () => {
					generation.current++;
					controller.abort();
					clearInterval(timer);
					unsubscribe();
					document.removeEventListener("visibilitychange", onVisibility);
				};
			}, [
				isChild,
				refresh,
				subscribeCommandExecuted
			]);
			const leave = (0, react.useCallback)(() => {
				if (leavingRef.current) return;
				leavingRef.current = true;
				setLeaving(true);
				setError(null);
				exitSwarm().then(async (failure) => {
					if (!aliveRef.current) return;
					if (failure !== null) setError(failure);
					await refresh();
				}, (reason) => {
					if (aliveRef.current) setError(reason instanceof Error ? reason.message : String(reason));
				}).finally(() => {
					leavingRef.current = false;
					if (aliveRef.current) setLeaving(false);
				});
			}, [exitSwarm, refresh]);
			if (isChild || mode?.sessionId !== sessionId) return null;
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(LiveSwarmChip, {
				sessionId,
				activatedAt: mode.updatedAt,
				t,
				leaving,
				error,
				onExit: leave
			}, sessionId);
		}
		function LiveSwarmChip({ sessionId, activatedAt, ...props }) {
			const { state } = useSwarmSession(sessionId);
			const label = state.offline || state.phase === "forbidden" || state.phase === "offline" ? props.t("mode.offline") : state.phase === "loading" ? props.t("mode.sync") : modeRunLabel(props.t, activatedAt, state.core);
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(SwarmModeChip, {
				...props,
				label
			});
		}
		// src/client/swarm-tab.ts
		/** Implementation identity; also the key of `sidebar.right.pane.tab`. */
		const SWARM_TAB_ID = "dsh-agyswarmplus/swarm";
		/** Kind used by `openTab('swarm', ...)`. */
		const SWARM_TAB_KIND = "swarm";
		// \0dsh-css:src/client/Bee.module.css.mjs
		const css$8 = ".swarm-Bee-module_bee{vertical-align:middle;pointer-events:none;flex:none;line-height:0;display:inline-block;position:relative}.swarm-Bee-module_canvas{width:100%;height:100%;image-rendering:pixelated;image-rendering:crisp-edges;display:block}.swarm-Bee-module_frameOne{opacity:0;position:absolute;inset:0}.swarm-Bee-module_working .swarm-Bee-module_frameOne{animation:.2s step-end infinite swarm-Bee-module_bee-flap}.swarm-Bee-module_waiting .swarm-Bee-module_frameOne{animation:.9s step-end infinite swarm-Bee-module_bee-flap}.swarm-Bee-module_landed .swarm-Bee-module_frameOne{display:none}@keyframes swarm-Bee-module_bee-flap{0%{opacity:0}50%{opacity:1}to{opacity:0}}.swarm-Bee-module_tile{background-color:color-mix(in srgb, var(--bee-color,#6b8cce) 20%, var(--sw-card,#fff));box-shadow:inset 0 0 0 1px color-mix(in srgb, var(--bee-color,#6b8cce) 24%, transparent);border-radius:8px;flex:none;justify-content:center;align-items:center;display:inline-flex;position:relative;overflow:hidden}.swarm-Bee-module_queenTile{background-color:#1c1b22;background-image:linear-gradient(30deg,#0000 45%,#ffffff0e 45% 55%,#0000 55%),linear-gradient(150deg,#0000 45%,#ffffff0e 45% 55%,#0000 55%);background-size:18px 14px;box-shadow:inset 0 0 0 1px #ffffff12}.swarm-Bee-module_statusDot{border:2px solid var(--sw-card,#fff);background:var(--sw-fg-faint,#9da5ab);box-sizing:content-box;border-radius:50%;width:9px;height:9px;position:absolute;bottom:3px;right:3px}.swarm-Bee-module_statusDot[data-status=working]{background:var(--sw-success,#63984f)}.swarm-Bee-module_statusDot[data-status=waiting],.swarm-Bee-module_statusDot[data-status=starting]{background:var(--sw-warning,#bca136)}.swarm-Bee-module_statusDot[data-status=done]{background:var(--sw-success,#63984f)}.swarm-Bee-module_statusDot[data-status=failed]{background:var(--sw-error,#cb3d3d)}.swarm-Bee-module_statusDot[data-status=stopped],.swarm-Bee-module_statusDot[data-status=removed]{background:var(--sw-fg-faint,#9da5ab)}@media (prefers-reduced-motion:reduce){.swarm-Bee-module_working .swarm-Bee-module_frameOne,.swarm-Bee-module_waiting .swarm-Bee-module_frameOne{opacity:0;animation:none}}";
		const tagId$8 = "dsh-agyswarmplus/Bee.module.css";
		if (typeof document !== "undefined") {
			const selector = "style[data-plugin-css=" + JSON.stringify(tagId$8) + "]";
			let tag = document.querySelector(selector);
			if (tag === null) {
				tag = document.createElement("style");
				tag.dataset.plugin = "dsh-agyswarmplus";
				tag.dataset.pluginCss = tagId$8;
				document.head.appendChild(tag);
			}
			if (tag.textContent !== css$8) tag.textContent = css$8;
		}
		var Bee_module_css_default = {
			"bee": "swarm-Bee-module_bee",
			"bee-flap": "swarm-Bee-module_bee-flap",
			"canvas": "swarm-Bee-module_canvas",
			"frameOne": "swarm-Bee-module_frameOne",
			"landed": "swarm-Bee-module_landed",
			"queenTile": "swarm-Bee-module_queenTile",
			"statusDot": "swarm-Bee-module_statusDot",
			"tile": "swarm-Bee-module_tile",
			"waiting": "swarm-Bee-module_waiting",
			"working": "swarm-Bee-module_working"
		};
		// src/client/Bee.tsx
		/**
		* Pixel bee artwork, drawn independently for dsh-agyswarmplus from a 22×18 integer
		* grid. The palette is derived from a stable hash of the member name so the
		* same worker reads as the same bee in Board, Members, Overview, and Graph.
		*
		* Reduced motion stops on the first frame. Canvas pixels are painted directly
		* and rendered with `image-rendering: pixelated`, so scaling stays crisp.
		*/
		const W = 22;
		const H = 18;
		function hashName(name) {
			let hash = 7;
			for (const character of name) hash = hash * 31 + character.charCodeAt(0) >>> 0;
			return hash;
		}
		function shiftHue(hue, target, amount) {
			return hue + ((target - hue + 540) % 360 - 180) * amount;
		}
		function hslHex(hue, saturation, lightness) {
			const h = (hue % 360 + 360) % 360;
			const s = saturation / 100;
			const l = lightness / 100;
			const k = (n) => (n + h / 30) % 12;
			const a = s * Math.min(l, 1 - l);
			const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
			return `#${[
				f(0),
				f(8),
				f(4)
			].map((x) => Math.round(x * 255).toString(16).padStart(2, "0")).join("")}`;
		}
		const WORKER_HUES = [
			12,
			150,
			262,
			330,
			196,
			228,
			96,
			28,
			290,
			175,
			350,
			60
		];
		/** Stable hue for a member name; the coordinator is always warm gold. */
		function beeHue(name) {
			if (name === "lead") return 46;
			return WORKER_HUES[hashName(name) % WORKER_HUES.length];
		}
		/** Mid-tone display color for a member name. */
		function beeColor(name) {
			return hslHex(beeHue(name), 78, 60);
		}
		function palette(name) {
			const h = beeHue(name);
			return {
				spec: hslHex(shiftHue(h, 55, .28), 96, 90),
				hi: hslHex(shiftHue(h, 55, .18), 90, 74),
				mid: hslHex(h, 78, 60),
				sh: hslHex(shiftHue(h, 265, .22), 58, 44),
				ol: hslHex(shiftHue(h, 265, .35), 42, 19),
				skh: hslHex(shiftHue(h, 265, .15), 20, 30),
				sk: hslHex(shiftHue(h, 265, .3), 24, 18),
				skd: hslHex(shiftHue(h, 265, .45), 32, 10)
			};
		}
		function artStateOf(mood) {
			if (mood === "working" || mood === "coordinator") return "working";
			if (mood === "waiting") return "waiting";
			return "landed";
		}
		function paintBee(canvas, name, mood, frame) {
			const c = canvas.getContext("2d");
			if (c === null) return;
			canvas.width = W;
			canvas.height = H;
			c.imageSmoothingEnabled = false;
			c.clearRect(0, 0, W, H);
			const paletteValue = palette(name);
			const queen = name === "lead";
			const landed = artStateOf(mood) === "landed";
			const draw = (x, y, color) => {
				if (x < 0 || y < 0 || x >= W || y >= H) return;
				c.fillStyle = color;
				c.fillRect(x, y, 1, 1);
			};
			const cx = 11;
			const cy = 10.5;
			const rx = 7.3;
			const ry = 4.8;
			const inside = (x, y) => {
				const nx = (x + .5 - cx) / rx;
				const ny = (y + .5 - cy) / ry;
				return nx * nx + ny * ny <= 1;
			};
			const light = (() => {
				const raw = [
					-.42,
					-.62,
					.66
				];
				const length = Math.hypot(...raw);
				return raw.map((value) => value / length);
			})();
			const neighbours = [
				[1, 0],
				[-1, 0],
				[0, 1],
				[0, -1]
			];
			const rows = (spec) => {
				const points = [];
				for (const [y, from, to] of spec) for (let x = from; x <= to; x += 1) points.push([x, y]);
				return points;
			};
			const drawWing = (points, glint) => {
				const set = new Set(points.map((point) => `${point[0]},${point[1]}`));
				for (const [x, y] of points) {
					const edge = neighbours.some(([dx, dy]) => !set.has(`${x + dx},${y + dy}`));
					draw(x, y, edge ? "rgba(140,160,192,0.9)" : "rgba(255,255,255,0.72)");
				}
				if (!glint) return;
				const tip = points.filter(([x, y]) => !neighbours.some(([dx, dy]) => !set.has(`${x + dx},${y + dy}`))).sort((a, b) => a[1] - b[1] || a[0] - b[0])[0];
				if (tip !== void 0) draw(tip[0], tip[1], "#FFFFFF");
			};
			let back = null;
			let front;
			if (landed) front = rows([[
				5,
				14,
				17
			], [
				6,
				13,
				18
			]]);
			else if (frame === 0) {
				back = rows([
					[
						1,
						16,
						17
					],
					[
						2,
						16,
						18
					],
					[
						3,
						15,
						18
					],
					[
						4,
						15,
						17
					],
					[
						5,
						15,
						16
					]
				]);
				front = rows([
					[
						0,
						13,
						14
					],
					[
						1,
						12,
						15
					],
					[
						2,
						11,
						15
					],
					[
						3,
						11,
						14
					],
					[
						4,
						11,
						13
					],
					[
						5,
						11,
						12
					]
				]);
			} else {
				back = rows([
					[
						3,
						16,
						18
					],
					[
						4,
						15,
						19
					],
					[
						5,
						16,
						18
					]
				]);
				front = rows([
					[
						3,
						13,
						16
					],
					[
						4,
						12,
						17
					],
					[
						5,
						12,
						17
					],
					[
						6,
						13,
						15
					]
				]);
			}
			if (back !== null) drawWing(back, false);
			const stripe = (x, y) => {
				const ny = (y + .5 - cy) / ry;
				const u = x + .5 + 1.15 * ny * ny;
				return u > 10.6 && u < 12.5 || u > 14.3 && u < 16.1 || u > 17.9;
			};
			for (let y = 0; y < H; y += 1) for (let x = 0; x < W; x += 1) {
				if (!inside(x, y)) continue;
				const nx = (x + .5 - cx) / rx;
				const ny = (y + .5 - cy) / ry;
				const rr = Math.min(1, nx * nx + ny * ny);
				const nz = Math.sqrt(1 - rr);
				const intensity = nx * light[0] + ny * light[1] + nz * light[2];
				draw(x, y, stripe(x, y) ? intensity > .8 ? paletteValue.skh : intensity > .3 ? paletteValue.sk : paletteValue.skd : intensity > .965 ? paletteValue.spec : intensity > .78 ? paletteValue.hi : intensity > .26 ? paletteValue.mid : paletteValue.sh);
			}
			for (let y = 0; y < H; y += 1) for (let x = 0; x < W; x += 1) {
				if (inside(x, y)) continue;
				const adjacent = neighbours.filter(([dx, dy]) => inside(x + dx, y + dy));
				if (adjacent.length === 0) continue;
				const nx = (x + .5 - cx) / rx;
				const ny = (y + .5 - cy) / ry;
				const n = Math.hypot(nx, ny);
				const direction = nx / n * light[0] + ny / n * light[1];
				const nextToStripe = adjacent.some(([dx, dy]) => stripe(x + dx, y + dy));
				draw(x, y, direction > .5 && !nextToStripe ? paletteValue.sh : paletteValue.ol);
			}
			draw(19, 10, paletteValue.ol);
			draw(20, 10, paletteValue.ol);
			draw(6, 9, "#FFFFFF");
			draw(7, 9, paletteValue.skd);
			draw(6, 10, paletteValue.skd);
			draw(7, 10, paletteValue.skd);
			draw(5, 11, "rgba(255,128,150,0.55)");
			draw(4, 11, "rgba(255,128,150,0.35)");
			if (queen) {
				const crown = "#F7CE5B";
				const bright = "#FFE9A6";
				const shade = "#C98A2B";
				for (let x = 5; x <= 9; x += 1) draw(x, 5, crown);
				for (const x of [
					5,
					7,
					9
				]) draw(x, 4, bright);
				draw(7, 3, bright);
				draw(5, 5, shade);
				draw(9, 5, shade);
				draw(7, 5, "#E4566A");
			} else {
				for (const [x, y] of [
					[7, 5],
					[6, 4],
					[5, 3]
				]) draw(x, y, paletteValue.ol);
				draw(4, 3, paletteValue.sk);
				for (const [x, y] of [
					[9, 5],
					[9, 4],
					[9, 3]
				]) draw(x, y, paletteValue.ol);
				draw(8, 2, paletteValue.sk);
			}
			drawWing(front, true);
		}
		/** Two-frame pixel bee avatar. */
		function Bee({ name, mood = "working", width = 22, height = 18, label, className }) {
			const first = (0, react.useRef)(null);
			const second = (0, react.useRef)(null);
			(0, react.useEffect)(() => {
				if (first.current !== null) paintBee(first.current, name, mood, 0);
				if (second.current !== null) paintBee(second.current, name, mood, 1);
			}, [name, mood]);
			const state = artStateOf(mood);
			const style = {
				width,
				height
			};
			const classes = [
				Bee_module_css_default.bee,
				state === "landed" ? Bee_module_css_default.landed : state === "waiting" ? Bee_module_css_default.waiting : Bee_module_css_default.working,
				className
			].filter(Boolean).join(" ");
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
				className: classes,
				style,
				"data-bee": name,
				"data-mood": mood,
				role: label === void 0 ? void 0 : "img",
				"aria-label": label,
				"aria-hidden": label === void 0 ? true : void 0,
				children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("canvas", {
					ref: first,
					className: Bee_module_css_default.canvas
				}), state !== "landed" && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("canvas", {
					ref: second,
					className: `${Bee_module_css_default.canvas} ${Bee_module_css_default.frameOne}`,
					"aria-hidden": "true"
				})]
			});
		}
		/** Bee mood derived from a member status. */
		function moodOf(status, isCoordinator = false) {
			if (isCoordinator) return "coordinator";
			switch (status) {
				case "working": return "working";
				case "waiting":
				case "starting": return "waiting";
				case "done": return "done";
				case "failed": return "failed";
				case "stopped":
				case "removed": return "stopped";
				default: return "waiting";
			}
		}
		const TILE_SIZES = {
			sm: {
				tile: 44,
				width: 32,
				height: 26
			},
			md: {
				tile: 50,
				width: 44,
				height: 36
			},
			lg: {
				tile: 72,
				width: 66,
				height: 54
			}
		};
		/** Tinted square tile behind one bee. */
		function BeeTile({ name, mood = "working", size = "md", showStatus = false, status, className, title }) {
			const dimensions = TILE_SIZES[size];
			const queen = name === "lead";
			const style = {
				"--bee-color": beeColor(name),
				width: dimensions.tile,
				height: dimensions.tile
			};
			const classes = [
				Bee_module_css_default.tile,
				queen ? Bee_module_css_default.queenTile : "",
				className
			].filter(Boolean).join(" ");
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
				className: classes,
				style,
				title,
				children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Bee, {
					name,
					mood,
					width: dimensions.width,
					height: dimensions.height
				}), showStatus && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("i", {
					className: Bee_module_css_default.statusDot,
					"data-status": status ?? "working",
					"aria-hidden": "true"
				})]
			});
		}
		/** Inline style helper for name-colored accents (e.g. member chips or graph dots). */
		function beeColorStyle(name) {
			return { "--bee-color": beeColor(name) };
		}
		// src/shared/feed.ts
		/** Case-insensitive message search predicate. */
		function matchesSearch(message, rawQuery) {
			const query = rawQuery.trim().toLocaleLowerCase();
			if (query.length === 0) return true;
			const haystack = [
				message.text,
				message.agent,
				message.channel,
				...message.to,
				message.broadcast ? "all @all" : ""
			].join("\n").toLocaleLowerCase();
			return query.split(/\s+/u).every((term) => haystack.includes(term));
		}
		/** Whether one message survives the feed filter. */
		function matchesFeedFilter(message, options) {
			if (options.channel !== void 0 && options.channel !== "" && message.channel !== options.channel) return false;
			if (options.agent !== void 0 && options.agent !== "" && message.agent !== options.agent) return false;
			return matchesSearch(message, options.search ?? "");
		}
		/**
		* Build feed entries, optionally filtering.
		*
		* Filtered-out messages break adjacency. A group never spans a gap or a hidden
		* message, so filtering cannot make originally non-consecutive posts appear
		* merged.
		*/
		function buildFeed(messages, options = {}) {
			const entries = [];
			let current = null;
			let previousRaw = null;
			const close = () => {
				if (current !== null) {
					entries.push({
						type: "group",
						group: current
					});
					current = null;
				}
			};
			for (const message of messages) {
				if (!matchesFeedFilter(message, options)) {
					close();
					previousRaw = message;
					continue;
				}
				if (message.kind === "system") {
					close();
					entries.push({
						type: "system",
						message
					});
					previousRaw = message;
					continue;
				}
				const adjacent = previousRaw !== null && previousRaw.seq + 1 === message.seq;
				if (current !== null && current.agent === message.agent && adjacent && current.lastSeq + 1 === message.seq && message.time - current.lastTime <= 6e5 && message.time >= current.lastTime && current !== null) current = {
					...current,
					lastSeq: message.seq,
					lastTime: message.time,
					messages: [...current.messages, message]
				};
				else {
					close();
					current = {
						key: `${message.agent}:${message.seq}`,
						agent: message.agent,
						firstSeq: message.seq,
						lastSeq: message.seq,
						firstTime: message.time,
						lastTime: message.time,
						messages: [message]
					};
				}
				previousRaw = message;
			}
			close();
			return entries;
		}
		/** Flatten feed entries back into messages in display order. */
		function feedMessages(entries) {
			const messages = [];
			for (const entry of entries) if (entry.type === "system") messages.push(entry.message);
			else messages.push(...entry.group.messages);
			return messages;
		}
		/** The unread divider: first visible message with seq greater than the human cursor. */
		function firstUnreadSeq(messages, humanLastReadSeq) {
			const found = messages.find((message) => message.seq > humanLastReadSeq);
			return found === void 0 ? null : found.seq;
		}
		// \0dsh-css:src/client/RichText.module.css.mjs
		const css$7 = ".swarm-RichText-module_body{min-width:0;color:var(--sw-fg,#1d1f21);overflow-wrap:anywhere;font-size:13px;line-height:1.55}.swarm-RichText-module_paragraph{margin:0}.swarm-RichText-module_paragraph+.swarm-RichText-module_paragraph{margin-top:6px}.swarm-RichText-module_mention{color:var(--sw-primary,#007acc);background:color-mix(in srgb, var(--sw-primary,#007acc) 9%, transparent);border-radius:4px;padding:0 2px;font-weight:550}.swarm-RichText-module_unknownMention{color:var(--sw-fg-muted,#5d676f);background:0 0;font-weight:400}.swarm-RichText-module_broadcast{background:color-mix(in srgb, var(--sw-primary,#007acc) 13%, transparent)}.swarm-RichText-module_citation{color:var(--sw-primary,#007acc);background:color-mix(in srgb, var(--sw-primary,#007acc) 8%, transparent);font-family:var(--sw-mono,ui-monospace, monospace);vertical-align:baseline;border-radius:4px;padding:0 3px;font-size:11px;line-height:1.45;display:inline-block}.swarm-RichText-module_citationButton{cursor:pointer;font:inherit;font-family:var(--sw-mono,ui-monospace, monospace);border:none;font-size:11px}.swarm-RichText-module_citationButton:hover{background:color-mix(in srgb, var(--sw-primary,#007acc) 16%, transparent)}.swarm-RichText-module_code{background:var(--sw-fill,#0000000f);font-family:var(--sw-mono,ui-monospace, monospace);border-radius:4px;padding:1px 4px;font-size:11.5px}.swarm-RichText-module_codeBlock{border:1px solid var(--sw-card-border,#00000014);background:var(--sw-field,#00000009);font-family:var(--sw-mono,ui-monospace, monospace);white-space:pre-wrap;overflow-wrap:anywhere;border-radius:6px;margin:6px 0;padding:8px 10px;font-size:11.5px;line-height:1.55}.swarm-RichText-module_mark{background:color-mix(in srgb, var(--sw-warning,#bca136) 42%, transparent);color:inherit;border-radius:2px;padding:0 1px}";
		const tagId$7 = "dsh-agyswarmplus/RichText.module.css";
		if (typeof document !== "undefined") {
			const selector = "style[data-plugin-css=" + JSON.stringify(tagId$7) + "]";
			let tag = document.querySelector(selector);
			if (tag === null) {
				tag = document.createElement("style");
				tag.dataset.plugin = "dsh-agyswarmplus";
				tag.dataset.pluginCss = tagId$7;
				document.head.appendChild(tag);
			}
			if (tag.textContent !== css$7) tag.textContent = css$7;
		}
		var RichText_module_css_default = {
			"body": "swarm-RichText-module_body",
			"broadcast": "swarm-RichText-module_broadcast",
			"citation": "swarm-RichText-module_citation",
			"citationButton": "swarm-RichText-module_citationButton",
			"code": "swarm-RichText-module_code",
			"codeBlock": "swarm-RichText-module_codeBlock",
			"mark": "swarm-RichText-module_mark",
			"mention": "swarm-RichText-module_mention",
			"paragraph": "swarm-RichText-module_paragraph",
			"unknownMention": "swarm-RichText-module_unknownMention"
		};
		// src/client/RichText.tsx
		function renderInline(text, props, keyPrefix) {
			const nodes = [];
			const knownNames = new Set(props.memberNames.map((name) => name.toLowerCase()));
			const ranges = [];
			let searchFrom = 0;
			const mentionRe = /(^|[^\p{L}\p{N}_-])@([\p{L}\p{N}_-]+)/gu;
			for (let match = mentionRe.exec(text); match !== null; match = mentionRe.exec(text)) {
				const prefix = match[1] ?? "";
				const raw = match[2] ?? "";
				const start = match.index + prefix.length;
				const end = start + 1 + raw.length;
				if (start < searchFrom) continue;
				const name = raw.toLowerCase();
				const known = name === "all" || knownNames.has(name);
				ranges.push({
					start,
					end,
					node: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
						className: name === "all" ? `${RichText_module_css_default.mention} ${RichText_module_css_default.broadcast}` : known ? RichText_module_css_default.mention : `${RichText_module_css_default.mention} ${RichText_module_css_default.unknownMention}`,
						children: text.slice(start, end)
					}, `${keyPrefix}-ment-${start}`)
				});
				searchFrom = end;
			}
			const citationRe = /#(\d+)/gu;
			for (let match = citationRe.exec(text); match !== null; match = citationRe.exec(text)) {
				const start = match.index;
				const end = start + match[0].length;
				if (ranges.some((range) => start < range.end && end > range.start)) continue;
				const seq = Number(match[1]);
				ranges.push({
					start,
					end,
					node: props.onJumpSeq === void 0 ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
						className: RichText_module_css_default.citation,
						children: match[0]
					}, `${keyPrefix}-cite-${start}`) : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
						type: "button",
						className: `${RichText_module_css_default.citation} ${RichText_module_css_default.citationButton}`,
						onClick: () => {
							props.onJumpSeq?.(seq);
						},
						"aria-label": `#${seq}`,
						children: match[0]
					}, `${keyPrefix}-cite-${start}`)
				});
			}
			ranges.sort((a, b) => a.start - b.start);
			let cursor = 0;
			for (const range of ranges) {
				if (range.start < cursor) continue;
				if (range.start > cursor) {
					const chunk = text.slice(cursor, range.start);
					nodes.push(...renderMarkdownPlain(chunk, props, `${keyPrefix}-t${cursor}`));
				}
				nodes.push(range.node);
				cursor = range.end;
			}
			if (cursor < text.length) nodes.push(...renderMarkdownPlain(text.slice(cursor), props, `${keyPrefix}-t${cursor}`));
			return nodes;
		}
		/** Parse inline code and bold in a mention-free substring. */
		function renderMarkdownPlain(text, props, keyPrefix) {
			const nodes = [];
			let cursor = 0;
			const re = /(`[^`\n]+`|\*\*[^*\n]+\*\*)/gu;
			for (let match = re.exec(text); match !== null; match = re.exec(text)) {
				if (match.index > cursor) nodes.push(...renderTextNodes(text.slice(cursor, match.index), props, `${keyPrefix}-p${cursor}`));
				const token = match[0];
				if (token.startsWith("`")) nodes.push(/* @__PURE__ */ (0, react_jsx_runtime.jsx)("code", {
					className: RichText_module_css_default.code,
					children: token.slice(1, -1)
				}, `${keyPrefix}-code-${match.index}`));
				else nodes.push(/* @__PURE__ */ (0, react_jsx_runtime.jsx)("strong", { children: renderTextNodes(token.slice(2, -2), props, `${keyPrefix}-b${match.index}`) }, `${keyPrefix}-strong-${match.index}`));
				cursor = match.index + token.length;
			}
			if (cursor < text.length) nodes.push(...renderTextNodes(text.slice(cursor), props, `${keyPrefix}-p${cursor}`));
			return nodes;
		}
		function renderTextNodes(text, props, keyPrefix) {
			if (text.length === 0) return [];
			if (props.highlight === void 0 || props.highlight.trim() === "") return [text];
			const lower = text.toLocaleLowerCase();
			const needle = props.highlight.trim().toLocaleLowerCase();
			if (!lower.includes(needle)) return [text];
			const nodes = [];
			let cursor = 0;
			let index = lower.indexOf(needle);
			let key = 0;
			while (index !== -1) {
				if (index > cursor) nodes.push(text.slice(cursor, index));
				nodes.push(/* @__PURE__ */ (0, react_jsx_runtime.jsx)("mark", {
					className: RichText_module_css_default.mark,
					children: text.slice(index, index + needle.length)
				}, `${keyPrefix}-mark-${key++}`));
				cursor = index + needle.length;
				index = lower.indexOf(needle, cursor);
			}
			if (cursor < text.length) nodes.push(text.slice(cursor));
			return nodes;
		}
		/**
		* Render a message body with fenced code blocks, simple paragraphs, and inline
		* formatting. Every string is rendered as React text; raw HTML is never parsed.
		*/
		function RichText({ text, memberNames, onJumpSeq, highlight }) {
			const props = {
				text,
				memberNames,
				...onJumpSeq === void 0 ? {} : { onJumpSeq },
				...highlight === void 0 ? {} : { highlight }
			};
			const blocks = [];
			const fence = /```[^\n]*\n?([\s\S]*?)```/gu;
			let cursor = 0;
			let key = 0;
			for (let match = fence.exec(text); match !== null; match = fence.exec(text)) {
				if (match.index > cursor) blocks.push(...renderParagraphs(text.slice(cursor, match.index), props, `b${key++}`));
				blocks.push(/* @__PURE__ */ (0, react_jsx_runtime.jsx)("pre", {
					className: RichText_module_css_default.codeBlock,
					children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("code", { children: match[1] ?? "" })
				}, `code-${key++}`));
				cursor = match.index + match[0].length;
			}
			if (cursor < text.length) blocks.push(...renderParagraphs(text.slice(cursor), props, `b${key++}`));
			if (blocks.length === 0) return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { className: RichText_module_css_default.body });
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
				className: RichText_module_css_default.body,
				children: blocks
			});
		}
		function renderParagraphs(text, props, keyPrefix) {
			const lines = text.replace(/^\n+|\n+$/gu, "").split("\n");
			const nodes = [];
			let paragraph = [];
			const flush = () => {
				if (paragraph.length === 0) return;
				const joined = paragraph.join("\n");
				nodes.push(/* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
					className: RichText_module_css_default.paragraph,
					children: joined.split("\n").map((line, index) => /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", { children: [index > 0 && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("br", {}), renderInline(line, props, `${keyPrefix}-${nodes.length}-${index}`)] }, index))
				}, `${keyPrefix}-p${nodes.length}`));
				paragraph = [];
			};
			for (const line of lines) if (line.trim() === "") flush();
			else paragraph.push(line);
			flush();
			return nodes;
		}
		// \0dsh-css:src/client/BoardView.module.css.mjs
		const css$6 = ".swarm-BoardView-module_root{flex-direction:column;height:100%;min-height:0;display:flex;position:relative}.swarm-BoardView-module_toolbar{border-bottom:1px solid var(--sw-border,#00000012);background:var(--sw-bg,#f7f7f8);flex-direction:column;flex:none;gap:7px;padding:8px 16px;display:flex}.swarm-BoardView-module_searchRow{align-items:center;gap:8px;display:flex}.swarm-BoardView-module_searchBox{background:var(--sw-field,#0000000b);min-width:0;height:32px;color:var(--sw-fg-muted,#5d676f);border:1px solid #0000;border-radius:8px;flex:1;align-items:center;gap:6px;padding:0 8px;display:flex}.swarm-BoardView-module_searchBox:focus-within{border-color:color-mix(in srgb, var(--sw-primary,#007acc) 55%, transparent);background:var(--sw-card,#fff)}.swarm-BoardView-module_searchBox input{min-width:0;color:var(--sw-fg,#1d1f21);background:0 0;border:none;outline:none;flex:1;font-family:inherit;font-size:13px}.swarm-BoardView-module_searchBox input::placeholder{color:var(--sw-fg-faint,#9da5ab)}.swarm-BoardView-module_clearSearch{width:20px;height:20px;color:var(--sw-fg-muted,#5d676f);cursor:pointer;background:0 0;border:none;border-radius:50%;flex:none;justify-content:center;align-items:center;display:inline-flex}.swarm-BoardView-module_clearSearch:hover{background:var(--sw-fill,#00000012)}.swarm-BoardView-module_followChip{border:1px solid var(--sw-border,#00000014);height:30px;color:var(--sw-fg-muted,#5d676f);white-space:nowrap;cursor:pointer;background:0 0;border-radius:8px;flex:none;align-items:center;gap:5px;padding:0 9px;font-family:inherit;font-size:11.5px;display:inline-flex}.swarm-BoardView-module_followChip:hover{background:var(--sw-fill,#0000000d)}.swarm-BoardView-module_followDot{background:var(--sw-fg-faint,#9da5ab);border-radius:50%;width:6px;height:6px}.swarm-BoardView-module_followOn{color:var(--sw-fg-2,#3d4348);border-color:color-mix(in srgb, var(--sw-success,#63984f) 35%, var(--sw-border,#00000014))}.swarm-BoardView-module_followOn .swarm-BoardView-module_followDot{background:var(--sw-success,#63984f)}.swarm-BoardView-module_chipRow{scrollbar-width:none;align-items:center;gap:5px;padding-bottom:1px;display:flex;overflow-x:auto}.swarm-BoardView-module_chipRow::-webkit-scrollbar{display:none}.swarm-BoardView-module_chip{color:var(--sw-fg-muted,#5d676f);white-space:nowrap;cursor:pointer;background:0 0;border:1px solid #0000;border-radius:7px;flex:none;padding:3px 8px;font-family:inherit;font-size:11.5px;line-height:1.4}.swarm-BoardView-module_chip:hover{background:var(--sw-fill,#0000000d);color:var(--sw-fg,#1d1f21)}.swarm-BoardView-module_chipActive{background:var(--sw-fill,#00000012);color:var(--sw-fg,#1d1f21);font-weight:550}.swarm-BoardView-module_hash{color:var(--sw-fg-faint,#9da5ab)}.swarm-BoardView-module_searchMeta{color:var(--sw-fg-muted,#5d676f);padding:1px 2px 0;font-size:11px}.swarm-BoardView-module_scroller{overscroll-behavior:contain;scrollbar-gutter:stable;flex:1;min-height:0;overflow:hidden auto}.swarm-BoardView-module_feed{max-width:760px;margin:0 auto;padding:8px 16px 36px}.swarm-BoardView-module_earlier{justify-content:center;gap:8px;padding:4px 0 10px;display:flex}.swarm-BoardView-module_earlierButton{border:1px solid var(--sw-border,#00000014);background:var(--sw-card,#fff);color:var(--sw-fg-2,#3d4348);cursor:pointer;border-radius:7px;padding:5px 10px;font-family:inherit;font-size:12px}.swarm-BoardView-module_earlierButton:hover:not(:disabled){background:var(--sw-fill,#0000000d)}.swarm-BoardView-module_earlierButton:disabled{opacity:.6;cursor:default}.swarm-BoardView-module_earlierError{color:var(--sw-error,#cb3d3d);align-self:center;font-size:11px}.swarm-BoardView-module_daySeparator{color:var(--sw-fg-faint,#9da5ab);font-variant-numeric:tabular-nums;align-items:center;gap:10px;margin:14px 0 6px;font-size:11px;display:flex}.swarm-BoardView-module_daySeparator:before,.swarm-BoardView-module_daySeparator:after{content:\"\";background:var(--sw-border,#00000012);flex:1;height:1px}.swarm-BoardView-module_group{border-radius:9px;align-items:flex-start;gap:10px;margin:0 -8px;padding:9px 8px;transition:background .12s;display:flex}.swarm-BoardView-module_group:hover{background:var(--sw-fill,#00000009)}.swarm-BoardView-module_avatarWrap{flex:none;padding-top:1px}.swarm-BoardView-module_avatarTile{background:color-mix(in srgb, var(--bee-color,#6b8cce) 20%, var(--sw-card,#fff));width:32px;height:28px;box-shadow:inset 0 0 0 1px color-mix(in srgb, var(--bee-color,#6b8cce) 22%, transparent);border-radius:7px;justify-content:center;align-items:center;display:inline-flex}.swarm-BoardView-module_groupMain{flex:1;min-width:0}.swarm-BoardView-module_groupHead{flex-wrap:wrap;align-items:center;gap:6px;min-height:18px;display:flex}.swarm-BoardView-module_groupAgent{color:var(--sw-fg,#1d1f21);overflow-wrap:anywhere;font-size:13px;font-weight:600}.swarm-BoardView-module_roleTag{background:color-mix(in srgb, var(--sw-warning,#bca136) 16%, transparent);color:var(--sw-fg-2,#3d4348);border-radius:4px;padding:1px 5px;font-size:10px;font-weight:550}.swarm-BoardView-module_groupTime{color:var(--sw-fg-faint,#9da5ab);font-variant-numeric:tabular-nums;white-space:nowrap;margin-left:auto;font-size:11px}.swarm-BoardView-module_groupMessages{flex-direction:column;gap:6px;margin-top:4px;display:flex}.swarm-BoardView-module_message{border-radius:6px;margin:0 -4px;padding:2px 4px 3px;transition:background .12s,box-shadow .12s}.swarm-BoardView-module_messageUnread{background:color-mix(in srgb, var(--sw-primary,#007acc) 4%, transparent)}.swarm-BoardView-module_messageTarget{background:color-mix(in srgb, var(--sw-warning,#bca136) 16%, transparent);box-shadow:0 0 0 1px color-mix(in srgb, var(--sw-warning,#bca136) 35%, transparent)}.swarm-BoardView-module_messageMeta{min-height:18px;color:var(--sw-fg-muted,#5d676f);font-variant-numeric:tabular-nums;flex-wrap:wrap;align-items:center;gap:6px;margin-bottom:2px;font-size:11px;display:flex}.swarm-BoardView-module_resultTag{background:color-mix(in srgb, var(--sw-success,#63984f) 14%, transparent);color:var(--sw-success,#63984f);border-radius:4px;padding:0 5px;font-size:10px;font-weight:550}.swarm-BoardView-module_recipients{color:var(--sw-fg-muted,#5d676f);flex-wrap:wrap;align-items:center;gap:3px;display:inline-flex}.swarm-BoardView-module_recipient,.swarm-BoardView-module_recipientBroadcast{color:var(--sw-primary,#007acc);font-weight:500}.swarm-BoardView-module_recipientBroadcast{background:color-mix(in srgb, var(--sw-primary,#007acc) 10%, transparent);border-radius:3px;padding:0 3px}.swarm-BoardView-module_seqButton{color:var(--sw-fg-faint,#9da5ab);font-family:var(--sw-mono,ui-monospace, monospace);cursor:pointer;background:0 0;border:none;border-radius:4px;margin-left:auto;padding:0 3px;font-size:10.5px}.swarm-BoardView-module_seqButton:hover{background:var(--sw-fill,#0000000f);color:var(--sw-primary,#007acc)}.swarm-BoardView-module_messageTime{color:var(--sw-fg-faint,#9da5ab);font-size:10.5px}.swarm-BoardView-module_messageFirst{display:none}.swarm-BoardView-module_unreadDivider{color:var(--sw-primary,#007acc);letter-spacing:.02em;align-items:center;gap:8px;margin:4px 0;font-size:10.5px;font-weight:600;display:flex}.swarm-BoardView-module_unreadDivider:before,.swarm-BoardView-module_unreadDivider:after{content:\"\";background:color-mix(in srgb, var(--sw-primary,#007acc) 32%, transparent);flex:1;height:1px}.swarm-BoardView-module_systemRow{color:var(--sw-fg-muted,#5d676f);align-items:flex-start;gap:8px;padding:6px 2px;font-size:11.5px;line-height:1.45;display:flex}.swarm-BoardView-module_systemLine{background:var(--sw-fg-faint,#9da5ab);border-radius:50%;flex:none;width:4px;height:4px;margin-top:6px}.swarm-BoardView-module_systemText{flex:1;min-width:0;font-size:11.5px}.swarm-BoardView-module_systemTime{color:var(--sw-fg-faint,#9da5ab);font-variant-numeric:tabular-nums;flex:none;font-size:10.5px}.swarm-BoardView-module_empty{text-align:center;color:var(--sw-fg-muted,#5d676f);flex-direction:column;align-items:center;padding:44px 16px;display:flex}.swarm-BoardView-module_emptyTitle{color:var(--sw-fg,#1d1f21);font-size:14px;font-weight:600}.swarm-BoardView-module_emptyBody{max-width:320px;margin:5px 0 12px;font-size:13px;line-height:1.5}.swarm-BoardView-module_feedEnd{height:4px}.swarm-BoardView-module_latestButton{border:1px solid var(--sw-border,#0000001a);background:var(--sw-card,#fff);color:var(--sw-fg,#1d1f21);cursor:pointer;z-index:5;border-radius:999px;align-items:center;gap:5px;padding:6px 11px;font-family:inherit;font-size:11.5px;font-weight:550;display:inline-flex;position:absolute;bottom:12px;right:16px;box-shadow:0 3px 10px #0000001f}.swarm-BoardView-module_latestButton:hover{background:var(--sw-field,#0000000a)}@container swarm (width<=430px){.swarm-BoardView-module_toolbar,.swarm-BoardView-module_feed{padding-left:12px;padding-right:12px}.swarm-BoardView-module_followChip{padding:0 7px}.swarm-BoardView-module_group{gap:8px}.swarm-BoardView-module_groupTime{margin-left:0}.swarm-BoardView-module_avatarTile{width:30px;height:26px}.swarm-BoardView-module_latestButton{bottom:10px;right:12px}}@media (prefers-reduced-motion:reduce){.swarm-BoardView-module_group,.swarm-BoardView-module_message{transition:none}}";
		const tagId$6 = "dsh-agyswarmplus/BoardView.module.css";
		if (typeof document !== "undefined") {
			const selector = "style[data-plugin-css=" + JSON.stringify(tagId$6) + "]";
			let tag = document.querySelector(selector);
			if (tag === null) {
				tag = document.createElement("style");
				tag.dataset.plugin = "dsh-agyswarmplus";
				tag.dataset.pluginCss = tagId$6;
				document.head.appendChild(tag);
			}
			if (tag.textContent !== css$6) tag.textContent = css$6;
		}
		var BoardView_module_css_default = {
			"avatarTile": "swarm-BoardView-module_avatarTile",
			"avatarWrap": "swarm-BoardView-module_avatarWrap",
			"chip": "swarm-BoardView-module_chip",
			"chipActive": "swarm-BoardView-module_chipActive",
			"chipRow": "swarm-BoardView-module_chipRow",
			"clearSearch": "swarm-BoardView-module_clearSearch",
			"daySeparator": "swarm-BoardView-module_daySeparator",
			"earlier": "swarm-BoardView-module_earlier",
			"earlierButton": "swarm-BoardView-module_earlierButton",
			"earlierError": "swarm-BoardView-module_earlierError",
			"empty": "swarm-BoardView-module_empty",
			"emptyBody": "swarm-BoardView-module_emptyBody",
			"emptyTitle": "swarm-BoardView-module_emptyTitle",
			"feed": "swarm-BoardView-module_feed",
			"feedEnd": "swarm-BoardView-module_feedEnd",
			"followChip": "swarm-BoardView-module_followChip",
			"followDot": "swarm-BoardView-module_followDot",
			"followOn": "swarm-BoardView-module_followOn",
			"group": "swarm-BoardView-module_group",
			"groupAgent": "swarm-BoardView-module_groupAgent",
			"groupHead": "swarm-BoardView-module_groupHead",
			"groupMain": "swarm-BoardView-module_groupMain",
			"groupMessages": "swarm-BoardView-module_groupMessages",
			"groupTime": "swarm-BoardView-module_groupTime",
			"hash": "swarm-BoardView-module_hash",
			"latestButton": "swarm-BoardView-module_latestButton",
			"message": "swarm-BoardView-module_message",
			"messageFirst": "swarm-BoardView-module_messageFirst",
			"messageMeta": "swarm-BoardView-module_messageMeta",
			"messageTarget": "swarm-BoardView-module_messageTarget",
			"messageTime": "swarm-BoardView-module_messageTime",
			"messageUnread": "swarm-BoardView-module_messageUnread",
			"recipient": "swarm-BoardView-module_recipient",
			"recipientBroadcast": "swarm-BoardView-module_recipientBroadcast",
			"recipients": "swarm-BoardView-module_recipients",
			"resultTag": "swarm-BoardView-module_resultTag",
			"roleTag": "swarm-BoardView-module_roleTag",
			"root": "swarm-BoardView-module_root",
			"scroller": "swarm-BoardView-module_scroller",
			"searchBox": "swarm-BoardView-module_searchBox",
			"searchMeta": "swarm-BoardView-module_searchMeta",
			"searchRow": "swarm-BoardView-module_searchRow",
			"seqButton": "swarm-BoardView-module_seqButton",
			"systemLine": "swarm-BoardView-module_systemLine",
			"systemRow": "swarm-BoardView-module_systemRow",
			"systemText": "swarm-BoardView-module_systemText",
			"systemTime": "swarm-BoardView-module_systemTime",
			"toolbar": "swarm-BoardView-module_toolbar",
			"unreadDivider": "swarm-BoardView-module_unreadDivider"
		};
		// src/client/BoardView.tsx
		/**
		* Board view: filtered, grouped message stream with human-only read cursor,
		* follow/pause behavior, server-side search over older history, and
		* citation jumps. Agent read cursors are never touched from this component.
		*/
		/** Collapse complete numbered shard groups (`researcher-1..N`) for display. */
		function collapseRecipients(names, members) {
			if (names.length === 0) return [];
			const set = new Set(names);
			const groups = /* @__PURE__ */ new Map();
			for (const member of members) {
				const match = /^(.+)-\d+$/u.exec(member.name);
				if (match === null) continue;
				const prefix = match[1];
				const list = groups.get(prefix) ?? [];
				list.push(member.name);
				groups.set(prefix, list);
			}
			const collapsed = /* @__PURE__ */ new Set();
			const result = [];
			for (const name of names) {
				const prefix = /^(.+)-\d+$/u.exec(name)?.[1];
				const group = prefix === void 0 ? void 0 : groups.get(prefix);
				if (group !== void 0 && group.length >= 2 && group.every((item) => set.has(item))) {
					if (!collapsed.has(prefix)) {
						collapsed.add(prefix);
						result.push(prefix);
					}
				} else result.push(name);
			}
			return result;
		}
		function statusOf(members, name) {
			return members.find((member) => member.name === name)?.status ?? "waiting";
		}
		/** Message board with grouping, filters, search, follow, and unread divider. */
		function BoardView({ core, state, store, messages, windowStart, head, t, locale, now, sessionId }) {
			const { members, channels } = core;
			const [kind, setKind] = (0, react.useState)("");
			const zh = locale.startsWith("zh");
			const cursorKey = humanCursorKey(core.swarmId, sessionId);
			const scrollerRef = (0, react.useRef)(null);
			const pendingEarlier = (0, react.useRef)(null);
			const highlightTimer = (0, react.useRef)(void 0);
			const [query, setQuery] = (0, react.useState)("");
			const [channel, setChannel] = (0, react.useState)("all");
			const [agent, setAgent] = (0, react.useState)("all");
			const [follow, setFollow] = (0, react.useState)(true);
			const [humanSeq, setHumanSeq] = (0, react.useState)(() => readStoredSeq(cursorKey) ?? core.head);
			const [highlightSeq, setHighlightSeq] = (0, react.useState)(null);
			const [searching, setSearching] = (0, react.useState)(false);
			const [searchInfo, setSearchInfo] = (0, react.useState)(void 0);
			const [searchFailed, setSearchFailed] = (0, react.useState)(false);
			const [earlierFailed, setEarlierFailed] = (0, react.useState)(false);
			const workerMembers = (0, react.useMemo)(() => members.filter((member) => member.isCoordinator !== true), [members]);
			const memberNames = (0, react.useMemo)(() => members.map((member) => member.name), [members]);
			const allChannels = (0, react.useMemo)(() => {
				const set = /* @__PURE__ */ new Set(["main", ...channels]);
				for (const message of messages) set.add(message.channel);
				return [...set];
			}, [channels, messages]);
			const senderNames = (0, react.useMemo)(() => {
				const seen = /* @__PURE__ */ new Set();
				const list = [];
				for (const message of messages) if (!seen.has(message.agent)) {
					seen.add(message.agent);
					list.push(message.agent);
				}
				if (channel !== "all") {
					const filtered = messages.filter((message) => message.channel === channel);
					return [core.members.find((member) => member.isCoordinator)?.name ?? "lead", ...workerMembers.map((member) => member.name)].filter((name) => filtered.some((message) => message.agent === name));
				}
				return [core.members.find((member) => member.isCoordinator)?.name ?? "lead", ...workerMembers.map((member) => member.name)].filter((name) => seen.has(name) || list.includes(name));
			}, [
				messages,
				channel,
				core.members,
				workerMembers
			]);
			(0, react.useEffect)(() => {
				const stored = readStoredSeq(cursorKey);
				setHumanSeq(stored ?? core.head);
				setFollow(true);
				setQuery("");
				setKind("");
				setChannel("all");
				setAgent("all");
				setSearchInfo(void 0);
				setEarlierFailed(false);
			}, [cursorKey]);
			(0, react.useEffect)(() => {
				if (!follow) return;
				if (core.head > humanSeq) {
					setHumanSeq(core.head);
					writeStoredSeq(cursorKey, core.head);
				}
			}, [
				follow,
				core.head,
				humanSeq,
				cursorKey
			]);
			const filteredMessages = (0, react.useMemo)(() => {
				const options = {
					...channel === "all" ? {} : { channel },
					...agent === "all" ? {} : { agent },
					search: query
				};
				return messages.filter((message) => (!kind || (message.intent ?? message.kind) === kind) && matchesFeedFilter(message, options));
			}, [
				messages,
				channel,
				agent,
				query,
				kind
			]);
			const entries = (0, react.useMemo)(() => buildFeed(filteredMessages, {
				...channel === "all" ? {} : { channel },
				...agent === "all" ? {} : { agent },
				search: query
			}), [
				filteredMessages,
				channel,
				agent,
				query
			]);
			const displayMessages = (0, react.useMemo)(() => feedMessages(entries), [entries]);
			const firstUnread = (0, react.useMemo)(() => firstUnreadSeq(displayMessages, humanSeq), [displayMessages, humanSeq]);
			const unreadCount = (0, react.useMemo)(() => messages.filter((message) => message.seq > humanSeq).length, [messages, humanSeq]);
			const onScroll = () => {
				const element = scrollerRef.current;
				if (element === null) return;
				if (pendingEarlier.current !== null) return;
				const nearBottom = element.scrollHeight - element.scrollTop - element.clientHeight <= 48;
				setFollow((previous) => previous === nearBottom ? previous : nearBottom);
			};
			(0, react.useLayoutEffect)(() => {
				const element = scrollerRef.current;
				if (element !== null && pendingEarlier.current !== null) {
					element.scrollTop += element.scrollHeight - pendingEarlier.current;
					pendingEarlier.current = null;
				}
			}, [messages[0]?.seq]);
			(0, react.useEffect)(() => {
				if (!follow) return;
				const element = scrollerRef.current;
				if (element !== null) element.scrollTop = element.scrollHeight;
			}, [
				follow,
				messages.length,
				channel,
				agent,
				query
			]);
			(0, react.useEffect)(() => {
				const trimmed = query.trim();
				if (trimmed === "") {
					setSearching(false);
					setSearchInfo(void 0);
					setSearchFailed(false);
					return;
				}
				const controller = new AbortController();
				setSearching(true);
				setSearchFailed(false);
				const timer = setTimeout(() => {
					(async () => {
						try {
							const result = await store.search(trimmed, controller.signal);
							if (controller.signal.aborted) return;
							if (result === void 0) setSearchInfo(void 0);
							else setSearchInfo({
								total: result.total,
								truncated: result.truncated
							});
						} catch (error) {
							if (!controller.signal.aborted) setSearchFailed(true);
						} finally {
							if (!controller.signal.aborted) setSearching(false);
						}
					})();
				}, 220);
				return () => {
					clearTimeout(timer);
					controller.abort();
				};
			}, [query, store]);
			(0, react.useEffect)(() => {
				if (highlightSeq === null) return void 0;
				const target = scrollerRef.current?.querySelector(`[data-message-seq="${highlightSeq}"]`);
				if (target !== null && target !== void 0) target.scrollIntoView({
					block: "center",
					behavior: "smooth"
				});
				if (highlightTimer.current !== void 0) clearTimeout(highlightTimer.current);
				highlightTimer.current = setTimeout(() => {
					setHighlightSeq(null);
				}, 1800);
				return () => {
					if (highlightTimer.current !== void 0) clearTimeout(highlightTimer.current);
				};
			}, [highlightSeq, displayMessages.length]);
			(0, react.useEffect)(() => () => {
				if (highlightTimer.current !== void 0) clearTimeout(highlightTimer.current);
			}, []);
			const jumpToSeq = async (seq) => {
				if (!Number.isFinite(seq) || seq <= 0) return;
				setQuery("");
				setKind("");
				setChannel("all");
				setAgent("all");
				setFollow(false);
				if (!messages.some((message) => message.seq === seq)) await store.ensureSeq(seq);
				setHighlightSeq(seq);
			};
			const scrollToLatest = () => {
				setFollow(true);
				const element = scrollerRef.current;
				if (element !== null) element.scrollTop = element.scrollHeight;
				const latest = Math.max(core.head, humanSeq);
				if (latest > humanSeq) {
					setHumanSeq(latest);
					writeStoredSeq(cursorKey, latest);
				}
			};
			const loadEarlier = async () => {
				const element = scrollerRef.current;
				if (element === null) return;
				pendingEarlier.current = element.scrollHeight;
				setEarlierFailed(false);
				if (await store.loadEarlier() === void 0) {
					pendingEarlier.current = null;
					setEarlierFailed(true);
				}
			};
			const clearFilters = () => {
				setQuery("");
				setKind("");
				setChannel("all");
				setAgent("all");
			};
			const hasFilter = kind !== "" || query.trim() !== "" || channel !== "all" || agent !== "all";
			const showChannels = allChannels.length > 1;
			let lastDay = "";
			const content = [];
			entries.forEach((entry, entryIndex) => {
				const firstTime = entry.type === "group" ? entry.group.firstTime : entry.message.time;
				const day = dayKey(firstTime);
				if (day !== lastDay) {
					lastDay = day;
					content.push(/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
						className: BoardView_module_css_default.daySeparator,
						role: "separator",
						"aria-label": formatDay(firstTime, locale),
						children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: formatDay(firstTime, locale) })
					}, `day-${day}`));
				}
				if (entry.type === "system") {
					content.push(/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: BoardView_module_css_default.systemRow,
						"data-system-message": entry.message.seq,
						children: [
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
								className: BoardView_module_css_default.systemLine,
								"aria-hidden": "true"
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
								className: BoardView_module_css_default.systemText,
								children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(RichText, {
									text: entry.message.text,
									memberNames,
									highlight: query,
									onJumpSeq: (seq) => {
										jumpToSeq(seq);
									}
								})
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
								className: BoardView_module_css_default.systemTime,
								children: formatClock(entry.message.time)
							})
						]
					}, `sys-${entry.message.seq}`));
					return;
				}
				const group = entry.group;
				const mood = moodOf(statusOf(members, group.agent), group.agent === "lead");
				content.push(/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("article", {
					className: BoardView_module_css_default.group,
					"data-group-agent": group.agent,
					"aria-label": `${group.agent}, ${group.messages.length} ${t("board.tab")}`,
					children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
						className: BoardView_module_css_default.avatarWrap,
						children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
							className: BoardView_module_css_default.avatarTile,
							style: beeColorStyle(group.agent),
							children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Bee, {
								name: group.agent,
								mood,
								width: 22,
								height: 18
							})
						})
					}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: BoardView_module_css_default.groupMain,
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
							className: BoardView_module_css_default.groupHead,
							children: [
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
									className: BoardView_module_css_default.groupAgent,
									children: group.agent
								}),
								group.agent === "lead" && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
									className: BoardView_module_css_default.roleTag,
									children: t("role.coordinator")
								}),
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
									className: BoardView_module_css_default.groupTime,
									title: formatDateTime(group.firstTime, locale, now),
									children: formatSpan(group.firstTime, group.lastTime)
								})
							]
						}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
							className: BoardView_module_css_default.groupMessages,
							children: group.messages.map((message, index) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)(MessageRow, {
								message,
								index,
								t,
								locale,
								members,
								memberNames,
								firstUnread,
								highlightSeq,
								query,
								onJumpSeq: (seq) => {
									jumpToSeq(seq);
								}
							}, message.seq))
						})]
					})]
				}, `group-${group.key}`));
			});
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("section", {
				className: BoardView_module_css_default.root,
				"data-swarm-board": "",
				"data-follow": follow ? "" : void 0,
				children: [
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: BoardView_module_css_default.toolbar,
						children: [
							/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
								className: BoardView_module_css_default.searchRow,
								children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("label", {
									className: BoardView_module_css_default.searchBox,
									children: [
										/* @__PURE__ */ (0, react_jsx_runtime.jsx)(IconSearch, { size: 14 }),
										/* @__PURE__ */ (0, react_jsx_runtime.jsx)("input", {
											type: "search",
											value: query,
											onChange: (event) => {
												setQuery(event.target.value);
											},
											placeholder: t("board.search"),
											"aria-label": t("board.searchAria"),
											autoComplete: "off",
											spellCheck: false
										}),
										query !== "" && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
											type: "button",
											className: BoardView_module_css_default.clearSearch,
											onClick: () => {
												setQuery("");
											},
											"aria-label": t("board.clearFilters"),
											children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(IconClose, { size: 12 })
										})
									]
								}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("button", {
									type: "button",
									className: `${BoardView_module_css_default.followChip} ${follow ? BoardView_module_css_default.followOn : ""}`,
									onClick: () => {
										if (follow) setFollow(false);
										else scrollToLatest();
									},
									"aria-pressed": follow,
									title: follow ? t("board.following") : t("board.paused"),
									children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
										className: BoardView_module_css_default.followDot,
										"aria-hidden": "true"
									}), follow ? t("board.following") : t("board.paused")]
								})]
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
								className: BoardView_module_css_default.chipRow,
								children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("select", {
									className: BoardView_module_css_default.chip,
									"aria-label": zh ? "消息类型" : "Message type",
									value: kind,
									onChange: (e) => setKind(e.target.value),
									children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("option", {
										value: "",
										children: zh ? "全部类型" : "All types"
									}), Object.keys(intentLabels).map((value) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)("option", {
										value,
										children: zh ? intentLabels[value] : value
									}, value))]
								})
							}),
							showChannels && /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
								className: BoardView_module_css_default.chipRow,
								role: "group",
								"aria-label": t("board.channels"),
								children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
									type: "button",
									className: `${BoardView_module_css_default.chip} ${channel === "all" ? BoardView_module_css_default.chipActive : ""}`,
									"aria-pressed": channel === "all",
									onClick: () => {
										setChannel("all");
									},
									children: t("board.allChannels")
								}), allChannels.map((name) => /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("button", {
									type: "button",
									className: `${BoardView_module_css_default.chip} ${channel === name ? BoardView_module_css_default.chipActive : ""}`,
									"aria-pressed": channel === name,
									onClick: () => {
										setChannel(name);
									},
									children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
										className: BoardView_module_css_default.hash,
										children: "#"
									}), name]
								}, name))]
							}),
							senderNames.length > 1 && /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
								className: BoardView_module_css_default.chipRow,
								role: "group",
								"aria-label": t("board.senders"),
								children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
									type: "button",
									className: `${BoardView_module_css_default.chip} ${agent === "all" ? BoardView_module_css_default.chipActive : ""}`,
									"aria-pressed": agent === "all",
									onClick: () => {
										setAgent("all");
									},
									children: t("board.allSenders")
								}), senderNames.map((name) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
									type: "button",
									className: `${BoardView_module_css_default.chip} ${agent === name ? BoardView_module_css_default.chipActive : ""}`,
									"aria-pressed": agent === name,
									onClick: () => {
										setAgent(name);
									},
									children: name
								}, name))]
							}),
							(searching || searchInfo !== void 0 || searchFailed) && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
								className: BoardView_module_css_default.searchMeta,
								role: "status",
								children: searchFailed ? t("board.searchFailed") : searching && searchInfo === void 0 ? t("board.searching") : searchInfo !== void 0 ? t("board.searchResults", { n: searchInfo.truncated ? `${searchInfo.total}+` : searchInfo.total }) : t("board.searching")
							})
						]
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
						ref: scrollerRef,
						className: BoardView_module_css_default.scroller,
						onScroll,
						"data-swarm-board-scroller": "",
						children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
							className: BoardView_module_css_default.feed,
							"aria-live": "polite",
							"aria-relevant": "additions",
							children: [
								windowStart > 1 && /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
									className: BoardView_module_css_default.earlier,
									children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
										type: "button",
										className: BoardView_module_css_default.earlierButton,
										onClick: () => {
											loadEarlier();
										},
										disabled: state.loadingEarlier,
										children: state.loadingEarlier ? t("board.loadingEarlier") : t("board.loadEarlier")
									}), earlierFailed && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
										className: BoardView_module_css_default.earlierError,
										children: t("board.noMatches")
									})]
								}),
								entries.length === 0 && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
									className: BoardView_module_css_default.empty,
									children: messages.length === 0 ? /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
										className: BoardView_module_css_default.emptyTitle,
										children: t("board.noMessages")
									}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
										className: BoardView_module_css_default.emptyBody,
										children: t("board.noMessagesBody")
									})] }) : hasFilter ? /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [
										/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
											className: BoardView_module_css_default.emptyTitle,
											children: t("board.noMatches")
										}),
										/* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
											className: BoardView_module_css_default.emptyBody,
											children: t("board.noMatchesBody")
										}),
										/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
											type: "button",
											className: BoardView_module_css_default.earlierButton,
											onClick: clearFilters,
											children: t("board.clearFilters")
										})
									] }) : /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
										className: BoardView_module_css_default.emptyTitle,
										children: t("board.noMessages")
									}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
										className: BoardView_module_css_default.emptyBody,
										children: t("board.noMessagesBody")
									})] })
								}),
								content,
								filteredMessages.length > 0 && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
									className: BoardView_module_css_default.feedEnd,
									"aria-hidden": "true",
									children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {})
								})
							]
						})
					}),
					(!follow || unreadCount > 0) && /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("button", {
						type: "button",
						className: BoardView_module_css_default.latestButton,
						onClick: scrollToLatest,
						"data-latest-button": "",
						children: [unreadCount > 0 ? t("board.newMessages", { n: unreadCount }) : t("board.latest"), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
							"aria-hidden": "true",
							children: "↓"
						})]
					})
				]
			});
		}
		const intentLabels = {
			progress: "进度",
			ack: "回执",
			finding: "发现",
			milestone: "里程碑",
			coordination: "协调",
			blocker: "阻塞",
			decision: "决策",
			critical: "告警",
			control: "控制",
			post: "普通",
			result: "结果",
			system: "系统"
		};
		function deliveryState(message, member, zh) {
			if (member?.confirmedSeq === message.seq) return zh ? "已确认" : "Confirmed";
			if (member && member.lastReadSeq >= message.seq) return zh ? "已读" : "Read";
			if (member?.deliveredSeq === message.seq) return zh ? "已送达" : "Delivered";
			return zh ? "已入板" : "Posted";
		}
		function MessageRow({ message, index, t, locale, members, memberNames, firstUnread, highlightSeq, query, onJumpSeq }) {
			const zh = locale.startsWith("zh");
			const names = collapseRecipients(message.to, members);
			const body = /* @__PURE__ */ (0, react_jsx_runtime.jsx)(RichText, {
				text: message.text,
				memberNames,
				highlight: query,
				onJumpSeq
			});
			const classes = [
				BoardView_module_css_default.message,
				highlightSeq === message.seq ? BoardView_module_css_default.messageTarget : "",
				message.seq >= (firstUnread ?? Number.POSITIVE_INFINITY) ? BoardView_module_css_default.messageUnread : ""
			].filter(Boolean).join(" ");
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [firstUnread !== null && message.seq === firstUnread && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
				className: BoardView_module_css_default.unreadDivider,
				role: "separator",
				children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: t("board.unreadDivider") })
			}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				className: classes,
				"data-message-seq": message.seq,
				"data-message-kind": message.kind,
				children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
					className: BoardView_module_css_default.messageMeta,
					children: [
						message.intent && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
							className: BoardView_module_css_default.resultTag,
							children: zh ? intentLabels[message.intent] : message.intent
						}),
						message.temp && /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
							className: BoardView_module_css_default.resultTag,
							children: [
								message.temp.id,
								" · ",
								message.temp.action
							]
						}),
						message.truncated && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: zh ? "已截断 · 完整结果见成员会话" : "Truncated · See member session" }),
						message.kind === "result" && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
							className: BoardView_module_css_default.resultTag,
							children: t("status.done")
						}),
						(names.length > 0 || message.broadcast) && /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
							className: BoardView_module_css_default.recipients,
							children: [
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
									"aria-hidden": "true",
									children: "→"
								}),
								names.map((name) => /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
									className: BoardView_module_css_default.recipient,
									children: [
										"@",
										name,
										" ",
										deliveryState(message, members.find((m) => m.name === name), zh)
									]
								}, name)),
								message.broadcast && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
									className: BoardView_module_css_default.recipientBroadcast,
									children: "@all"
								})
							]
						}),
						index === 0 && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
							className: BoardView_module_css_default.messageFirst,
							"aria-hidden": "true"
						}),
						/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("button", {
							type: "button",
							className: BoardView_module_css_default.seqButton,
							onClick: () => {
								onJumpSeq(message.seq);
							},
							title: t("board.jumpToSeq", { seq: message.seq }),
							"aria-label": t("board.jumpToSeq", { seq: message.seq }),
							children: ["#", message.seq]
						}),
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
							className: BoardView_module_css_default.messageTime,
							title: formatDateTime(message.time, locale),
							children: formatClock(message.time)
						})
					]
				}), message.intent === "ack" && !query && highlightSeq !== message.seq ? /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("details", { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("summary", { children: zh ? "查看回执" : "Show acknowledgement" }), body] }) : body]
			})] });
		}
		// \0dsh-css:src/client/OverviewView.module.css.mjs
		const css$5 = ".swarm-OverviewView-module_root{flex-direction:column;gap:10px;display:flex}.swarm-OverviewView-module_card{border:1px solid var(--sw-card-border,#00000014);background:var(--sw-card,#fff);border-radius:10px;padding:12px 14px}.swarm-OverviewView-module_cardKicker{color:var(--sw-fg-muted,#5d676f);letter-spacing:.04em;text-transform:uppercase;font-size:11px;font-weight:600}.swarm-OverviewView-module_cardHeader{justify-content:space-between;align-items:flex-start;gap:12px;display:flex}.swarm-OverviewView-module_goalTitle{color:var(--sw-fg,#1d1f21);overflow-wrap:anywhere;margin:6px 0 0;font-size:15px;font-weight:600;line-height:1.4}.swarm-OverviewView-module_goalLine{color:var(--sw-fg-2,#3d4348);overflow-wrap:anywhere;margin:6px 0 0;font-size:13px;line-height:1.55}.swarm-OverviewView-module_phase{background:var(--sw-fill,#0000000f);color:var(--sw-fg-2,#3d4348);letter-spacing:0;text-transform:none;border-radius:999px;padding:1px 7px;font-size:11px}.swarm-OverviewView-module_runningSummary{color:var(--sw-fg,#1d1f21);margin-top:5px;font-size:13px;font-weight:550}.swarm-OverviewView-module_phaseChips{padding-top:4px}.swarm-OverviewView-module_pulseDot{background:var(--sw-fg-faint,#9da5ab);border-radius:50%;width:7px;height:7px;display:inline-block}.swarm-OverviewView-module_pulseDot[data-live]{background:var(--sw-success,#63984f);box-shadow:0 0 0 0 color-mix(in srgb, var(--sw-success,#63984f) 45%, transparent);animation:2.4s ease-out infinite swarm-OverviewView-module_live-pulse}.swarm-OverviewView-module_runningList{flex-direction:column;gap:6px;margin-top:10px;display:flex}.swarm-OverviewView-module_runningRow{border-radius:8px;align-items:center;gap:10px;padding:6px 4px;display:flex}.swarm-OverviewView-module_runningRow:hover{background:var(--sw-fill,#0000000a)}.swarm-OverviewView-module_runningText{flex:1;min-width:0}.swarm-OverviewView-module_runningName{color:var(--sw-fg,#1d1f21);flex-wrap:wrap;align-items:center;gap:6px;font-size:13px;font-weight:550;display:flex}.swarm-OverviewView-module_roleTag,.swarm-OverviewView-module_modelTag{background:var(--sw-fill,#0000000f);color:var(--sw-fg-muted,#5d676f);border-radius:4px;padding:1px 5px;font-size:10.5px;font-weight:500}.swarm-OverviewView-module_statusText{color:var(--sw-fg-muted,#5d676f);font-size:11px;font-weight:500}.swarm-OverviewView-module_statusText[data-status=working],.swarm-OverviewView-module_statusText[data-status=starting]{color:var(--sw-success,#63984f)}.swarm-OverviewView-module_statusText[data-status=waiting]{color:var(--sw-warning,#bca136)}.swarm-OverviewView-module_statusText[data-status=failed]{color:var(--sw-error,#cb3d3d)}.swarm-OverviewView-module_runningTask{color:var(--sw-fg-muted,#5d676f);overflow-wrap:anywhere;margin-top:2px;font-size:12px;line-height:1.45}.swarm-OverviewView-module_ghostButton{color:var(--sw-fg-muted,#5d676f);cursor:pointer;background:0 0;border:none;border-radius:6px;flex:none;padding:4px 8px;font-family:inherit;font-size:11px}.swarm-OverviewView-module_ghostButton:hover{background:var(--sw-fill,#0000000f);color:var(--sw-fg,#1d1f21)}.swarm-OverviewView-module_runningEmpty{color:var(--sw-fg-muted,#5d676f);padding:8px 0 2px;font-size:12px;line-height:1.5}.swarm-OverviewView-module_runningEmptyTitle{color:var(--sw-fg-2,#3d4348);font-size:13px;font-weight:550}.swarm-OverviewView-module_runningEmpty p{margin:3px 0 0}.swarm-OverviewView-module_progressHead{justify-content:space-between;align-items:flex-end;gap:12px;display:flex}.swarm-OverviewView-module_progressTitle{color:var(--sw-fg,#1d1f21);margin-top:5px;font-size:13px;font-weight:550}.swarm-OverviewView-module_progressNumbers{color:var(--sw-fg,#1d1f21);font-variant-numeric:tabular-nums;align-items:baseline;gap:8px;font-size:13px;display:flex}.swarm-OverviewView-module_progressNumbers strong{font-size:16px;font-weight:600}.swarm-OverviewView-module_failedText{color:var(--sw-error,#cb3d3d);font-size:11px}.swarm-OverviewView-module_progressTrack{background:var(--sw-fill,#00000012);border-radius:999px;height:5px;margin-top:10px;overflow:hidden}.swarm-OverviewView-module_progressFill{border-radius:inherit;background:var(--sw-success,#63984f);height:100%;transition:width .3s;display:block}.swarm-OverviewView-module_threads{flex-direction:column;gap:8px;margin-top:10px;display:flex}.swarm-OverviewView-module_thread{border:1px solid var(--sw-border,#00000014);background:var(--sw-field,#00000006);border-radius:8px;padding:8px 10px}.swarm-OverviewView-module_threadHead{justify-content:space-between;align-items:center;gap:8px;display:flex}.swarm-OverviewView-module_threadTitleWrap{flex-wrap:wrap;align-items:center;gap:6px;min-width:0;display:flex}.swarm-OverviewView-module_threadDot{background:var(--sw-fg-faint,#9da5ab);border-radius:50%;flex:none;width:7px;height:7px}.swarm-OverviewView-module_threadDot[data-state=working]{background:var(--sw-success,#63984f)}.swarm-OverviewView-module_threadDot[data-state=waiting]{background:var(--sw-warning,#bca136)}.swarm-OverviewView-module_threadDot[data-state=done]{background:var(--sw-success,#63984f)}.swarm-OverviewView-module_threadDot[data-state=failed]{background:var(--sw-error,#cb3d3d)}.swarm-OverviewView-module_threadTitle{color:var(--sw-fg,#1d1f21);font-size:13px;font-weight:600}.swarm-OverviewView-module_threadState{color:var(--sw-fg-muted,#5d676f);font-size:11px}.swarm-OverviewView-module_threadCount{color:var(--sw-fg-muted,#5d676f);font-variant-numeric:tabular-nums;font-size:11px}.swarm-OverviewView-module_threadGoal{color:var(--sw-fg-muted,#5d676f);margin:4px 0 0;font-size:12px;line-height:1.45}.swarm-OverviewView-module_threadBar{background:var(--sw-fill,#00000012);border-radius:999px;height:3px;margin:8px 0 7px;overflow:hidden}.swarm-OverviewView-module_threadBar span{border-radius:inherit;background:var(--sw-fg-faint,#9da5ab);height:100%;transition:width .3s;display:block}.swarm-OverviewView-module_threadBar span[data-state=working],.swarm-OverviewView-module_threadBar span[data-state=done]{background:var(--sw-success,#63984f)}.swarm-OverviewView-module_threadBar span[data-state=waiting]{background:var(--sw-warning,#bca136)}.swarm-OverviewView-module_threadBar span[data-state=failed]{background:var(--sw-error,#cb3d3d)}.swarm-OverviewView-module_taskList{flex-direction:column;gap:2px;display:flex}.swarm-OverviewView-module_taskRow{width:100%;color:inherit;text-align:left;cursor:pointer;background:0 0;border:none;border-radius:7px;align-items:center;gap:9px;padding:5px 4px;font-family:inherit;display:flex}.swarm-OverviewView-module_taskRow:hover{background:var(--sw-fill,#0000000d)}.swarm-OverviewView-module_taskText{flex-direction:column;flex:1;gap:1px;min-width:0;display:flex}.swarm-OverviewView-module_taskName{color:var(--sw-fg,#1d1f21);flex-wrap:wrap;align-items:center;gap:5px;font-size:12.5px;font-weight:550;display:flex}.swarm-OverviewView-module_taskBody{color:var(--sw-fg-muted,#5d676f);overflow-wrap:anywhere;font-size:12px;line-height:1.4}.swarm-OverviewView-module_taskStatus{color:var(--sw-fg-muted,#5d676f);white-space:nowrap;flex:none;font-size:11px}.swarm-OverviewView-module_taskStatus[data-status=working],.swarm-OverviewView-module_taskStatus[data-status=starting],.swarm-OverviewView-module_taskStatus[data-status=done]{color:var(--sw-success,#63984f)}.swarm-OverviewView-module_taskStatus[data-status=waiting]{color:var(--sw-warning,#bca136)}.swarm-OverviewView-module_taskStatus[data-status=failed]{color:var(--sw-error,#cb3d3d)}.swarm-OverviewView-module_teamRow{flex-wrap:wrap;align-items:center;gap:12px;margin-top:10px;display:flex}.swarm-OverviewView-module_coordinator{flex:none;align-items:center;gap:9px;display:flex}.swarm-OverviewView-module_crewName{color:var(--sw-fg,#1d1f21);font-size:13px;font-weight:600}.swarm-OverviewView-module_crewRole{color:var(--sw-fg-muted,#5d676f);font-size:11px}.swarm-OverviewView-module_crew{flex-wrap:wrap;align-items:center;gap:6px;min-width:0;display:flex}.swarm-OverviewView-module_crewChip{border:1px solid var(--sw-border,#00000014);color:var(--sw-fg-2,#3d4348);cursor:pointer;background:0 0;border-radius:8px;align-items:center;gap:5px;padding:3px 8px;font-family:inherit;font-size:11.5px;display:inline-flex}.swarm-OverviewView-module_crewMember{padding:2px 6px 2px 3px}.swarm-OverviewView-module_crewChip:hover{background:var(--sw-fill,#0000000d)}.swarm-OverviewView-module_crewChipActive{border-color:color-mix(in srgb, var(--sw-primary,#007acc) 50%, transparent);background:color-mix(in srgb, var(--sw-primary,#007acc) 8%, transparent);color:var(--sw-fg,#1d1f21)}.swarm-OverviewView-module_reelHead{justify-content:space-between;align-items:center;gap:8px;display:flex}.swarm-OverviewView-module_reelMeta{color:var(--sw-fg-muted,#5d676f);font-variant-numeric:tabular-nums;font-size:11px}.swarm-OverviewView-module_reelStage{border:1px solid var(--sw-border,#00000014);cursor:zoom-in;background:#0b0c0e;border-radius:8px;width:100%;margin-top:8px;padding:0;display:block;overflow:hidden}.swarm-OverviewView-module_reelStage img{aspect-ratio:16/10;object-fit:contain;width:100%;display:block}.swarm-OverviewView-module_reelControls{align-items:center;gap:8px;margin-top:8px;display:flex}.swarm-OverviewView-module_iconButton{border:1px solid var(--sw-border,#00000014);width:26px;height:26px;color:var(--sw-fg-2,#3d4348);cursor:pointer;background:0 0;border-radius:6px;flex:none;justify-content:center;align-items:center;display:inline-flex}.swarm-OverviewView-module_iconButton:hover{background:var(--sw-fill,#0000000d)}.swarm-OverviewView-module_reelRange{min-width:0;accent-color:var(--sw-primary,#007acc);flex:1}.swarm-OverviewView-module_reelCaption{color:var(--sw-fg-2,#3d4348);margin-top:6px;font-size:12px;line-height:1.45}.swarm-OverviewView-module_reelTime{color:var(--sw-fg-muted,#5d676f);margin-top:3px;font-size:11px}.swarm-OverviewView-module_muted{color:var(--sw-fg-muted,#5d676f);margin:8px 0 0;font-size:12px}.swarm-OverviewView-module_empty{text-align:center;color:var(--sw-fg-muted,#5d676f);flex-direction:column;align-items:center;padding:48px 16px;display:flex}.swarm-OverviewView-module_emptyIcon{gap:4px;margin-bottom:10px;display:flex}.swarm-OverviewView-module_emptyHex{background:color-mix(in srgb, var(--sw-primary,#007acc) 22%, transparent);border-radius:4px;width:14px;height:14px;transform:rotate(30deg)}.swarm-OverviewView-module_emptyHex:nth-child(2){transform:translateY(6px)rotate(30deg)}.swarm-OverviewView-module_emptyTitle{color:var(--sw-fg,#1d1f21);margin:0;font-size:14px;font-weight:600}.swarm-OverviewView-module_emptyBody{max-width:300px;margin:5px 0 12px;font-size:13px;line-height:1.5}.swarm-OverviewView-module_primaryButton{background:var(--sw-primary,#007acc);color:#fff;cursor:pointer;border:none;border-radius:7px;padding:6px 12px;font-family:inherit;font-size:12.5px;font-weight:550}.swarm-OverviewView-module_lightbox{z-index:1300;color:#f1f3f4;font-family:var(--sw-font,system-ui, sans-serif);background:#0b0c0e;flex-direction:column;padding:12px;display:flex;position:fixed;inset:0}.swarm-OverviewView-module_lightboxHeader{justify-content:space-between;align-items:flex-start;gap:12px;padding:4px 4px 10px;display:flex}.swarm-OverviewView-module_lightboxTitle{font-size:13px;font-weight:600}.swarm-OverviewView-module_lightboxMeta{color:#f1f3f4ad;margin-top:2px;font-size:12px}.swarm-OverviewView-module_lightboxClose,.swarm-OverviewView-module_lightboxButton{color:#f1f3f4;cursor:pointer;background:#ffffff12;border:1px solid #ffffff29;border-radius:8px;justify-content:center;align-items:center;width:32px;height:32px;display:inline-flex}.swarm-OverviewView-module_lightboxStage{flex:1;justify-content:center;align-items:center;min-height:0;display:flex}.swarm-OverviewView-module_lightboxStage img{object-fit:contain;border-radius:8px;max-width:100%;max-height:100%}.swarm-OverviewView-module_lightboxFooter{align-items:center;gap:12px;padding:10px 4px 4px;display:flex}.swarm-OverviewView-module_lightboxCaption{color:#f1f3f4d9;text-align:center;flex:1;min-width:0;font-size:12.5px;line-height:1.45}@keyframes swarm-OverviewView-module_live-pulse{0%{box-shadow:0 0 0 0 color-mix(in srgb, var(--sw-success,#63984f) 45%, transparent)}70%{box-shadow:0 0 0 5px #0000}to{box-shadow:0 0 #0000}}@container swarm (width<=430px){.swarm-OverviewView-module_card{padding:10px 12px}.swarm-OverviewView-module_runningRow{gap:8px}.swarm-OverviewView-module_runningRow .swarm-OverviewView-module_ghostButton{display:none}.swarm-OverviewView-module_teamRow{align-items:flex-start}.swarm-OverviewView-module_lightbox{padding:8px}}@media (prefers-reduced-motion:reduce){.swarm-OverviewView-module_pulseDot[data-live]{animation:none}.swarm-OverviewView-module_progressFill,.swarm-OverviewView-module_threadBar span{transition:none}}";
		const tagId$5 = "dsh-agyswarmplus/OverviewView.module.css";
		if (typeof document !== "undefined") {
			const selector = "style[data-plugin-css=" + JSON.stringify(tagId$5) + "]";
			let tag = document.querySelector(selector);
			if (tag === null) {
				tag = document.createElement("style");
				tag.dataset.plugin = "dsh-agyswarmplus";
				tag.dataset.pluginCss = tagId$5;
				document.head.appendChild(tag);
			}
			if (tag.textContent !== css$5) tag.textContent = css$5;
		}
		var OverviewView_module_css_default = {
			"card": "swarm-OverviewView-module_card",
			"cardHeader": "swarm-OverviewView-module_cardHeader",
			"cardKicker": "swarm-OverviewView-module_cardKicker",
			"coordinator": "swarm-OverviewView-module_coordinator",
			"crew": "swarm-OverviewView-module_crew",
			"crewChip": "swarm-OverviewView-module_crewChip",
			"crewChipActive": "swarm-OverviewView-module_crewChipActive",
			"crewMember": "swarm-OverviewView-module_crewMember",
			"crewName": "swarm-OverviewView-module_crewName",
			"crewRole": "swarm-OverviewView-module_crewRole",
			"empty": "swarm-OverviewView-module_empty",
			"emptyBody": "swarm-OverviewView-module_emptyBody",
			"emptyHex": "swarm-OverviewView-module_emptyHex",
			"emptyIcon": "swarm-OverviewView-module_emptyIcon",
			"emptyTitle": "swarm-OverviewView-module_emptyTitle",
			"failedText": "swarm-OverviewView-module_failedText",
			"ghostButton": "swarm-OverviewView-module_ghostButton",
			"goalLine": "swarm-OverviewView-module_goalLine",
			"goalTitle": "swarm-OverviewView-module_goalTitle",
			"iconButton": "swarm-OverviewView-module_iconButton",
			"lightbox": "swarm-OverviewView-module_lightbox",
			"lightboxButton": "swarm-OverviewView-module_lightboxButton",
			"lightboxCaption": "swarm-OverviewView-module_lightboxCaption",
			"lightboxClose": "swarm-OverviewView-module_lightboxClose",
			"lightboxFooter": "swarm-OverviewView-module_lightboxFooter",
			"lightboxHeader": "swarm-OverviewView-module_lightboxHeader",
			"lightboxMeta": "swarm-OverviewView-module_lightboxMeta",
			"lightboxStage": "swarm-OverviewView-module_lightboxStage",
			"lightboxTitle": "swarm-OverviewView-module_lightboxTitle",
			"live-pulse": "swarm-OverviewView-module_live-pulse",
			"modelTag": "swarm-OverviewView-module_modelTag",
			"muted": "swarm-OverviewView-module_muted",
			"phase": "swarm-OverviewView-module_phase",
			"phaseChips": "swarm-OverviewView-module_phaseChips",
			"primaryButton": "swarm-OverviewView-module_primaryButton",
			"progressFill": "swarm-OverviewView-module_progressFill",
			"progressHead": "swarm-OverviewView-module_progressHead",
			"progressNumbers": "swarm-OverviewView-module_progressNumbers",
			"progressTitle": "swarm-OverviewView-module_progressTitle",
			"progressTrack": "swarm-OverviewView-module_progressTrack",
			"pulseDot": "swarm-OverviewView-module_pulseDot",
			"reelCaption": "swarm-OverviewView-module_reelCaption",
			"reelControls": "swarm-OverviewView-module_reelControls",
			"reelHead": "swarm-OverviewView-module_reelHead",
			"reelMeta": "swarm-OverviewView-module_reelMeta",
			"reelRange": "swarm-OverviewView-module_reelRange",
			"reelStage": "swarm-OverviewView-module_reelStage",
			"reelTime": "swarm-OverviewView-module_reelTime",
			"roleTag": "swarm-OverviewView-module_roleTag",
			"root": "swarm-OverviewView-module_root",
			"runningEmpty": "swarm-OverviewView-module_runningEmpty",
			"runningEmptyTitle": "swarm-OverviewView-module_runningEmptyTitle",
			"runningList": "swarm-OverviewView-module_runningList",
			"runningName": "swarm-OverviewView-module_runningName",
			"runningRow": "swarm-OverviewView-module_runningRow",
			"runningSummary": "swarm-OverviewView-module_runningSummary",
			"runningTask": "swarm-OverviewView-module_runningTask",
			"runningText": "swarm-OverviewView-module_runningText",
			"statusText": "swarm-OverviewView-module_statusText",
			"taskBody": "swarm-OverviewView-module_taskBody",
			"taskList": "swarm-OverviewView-module_taskList",
			"taskName": "swarm-OverviewView-module_taskName",
			"taskRow": "swarm-OverviewView-module_taskRow",
			"taskStatus": "swarm-OverviewView-module_taskStatus",
			"taskText": "swarm-OverviewView-module_taskText",
			"teamRow": "swarm-OverviewView-module_teamRow",
			"thread": "swarm-OverviewView-module_thread",
			"threadBar": "swarm-OverviewView-module_threadBar",
			"threadCount": "swarm-OverviewView-module_threadCount",
			"threadDot": "swarm-OverviewView-module_threadDot",
			"threadGoal": "swarm-OverviewView-module_threadGoal",
			"threadHead": "swarm-OverviewView-module_threadHead",
			"threadState": "swarm-OverviewView-module_threadState",
			"threadTitle": "swarm-OverviewView-module_threadTitle",
			"threadTitleWrap": "swarm-OverviewView-module_threadTitleWrap",
			"threads": "swarm-OverviewView-module_threads"
		};
		// src/client/OverviewView.tsx
		/** Structured Overview: goal, live work, task/thread progress, team, and optional screenshots. */
		function threadState(members) {
			if (members.length === 0) return "queued";
			if (members.some((member) => member.status === "working" || member.status === "starting")) return "working";
			if (members.some((member) => member.status === "waiting")) return "waiting";
			if (members.some((member) => member.status === "failed")) return "failed";
			if (members.every((member) => member.status === "done" || member.status === "removed")) return "done";
			return "queued";
		}
		function threadLabel(state, t) {
			switch (state) {
				case "done": return t("overview.threadDone");
				case "working": return t("overview.threadWorking");
				case "waiting": return t("overview.threadWaiting");
				case "failed": return t("overview.threadFailed");
				default: return t("overview.threadQueued");
			}
		}
		function statusLabel(status, t, isCoordinator = false) {
			if (isCoordinator) return t("status.coordinator");
			switch (status) {
				case "working": return t("status.working");
				case "waiting": return t("status.waiting");
				case "starting": return t("status.starting");
				case "done": return t("status.done");
				case "failed": return t("status.failed");
				case "stopped": return t("status.stopped");
				case "removed": return t("status.removed");
			}
		}
		/** Structured Overview view. */
		function OverviewView({ core, t, locale, now, onSelectMember, onGoBoard }) {
			const { plan, members, screenshots, viewer } = core;
			const [selectedWorker, setSelectedWorker] = (0, react.useState)("all");
			const [shotIndex, setShotIndex] = (0, react.useState)(0);
			const [lightbox, setLightbox] = (0, react.useState)(false);
			const coordinator = members.find((member) => member.isCoordinator === true);
			const workers = (0, react.useMemo)(() => members.filter((member) => member.isCoordinator !== true), [members]);
			const workerByName = (0, react.useMemo)(() => new Map(workers.map((member) => [member.name, member])), [workers]);
			const hasOverview = plan.threads.length > 0 || plan.goal.line.trim() !== "" || workers.length > 0 || screenshots.length > 0;
			(0, react.useEffect)(() => {
				if (selectedWorker !== "all" && !workerByName.has(selectedWorker)) setSelectedWorker("all");
			}, [selectedWorker, workerByName]);
			(0, react.useEffect)(() => {
				if (screenshots.length === 0) setShotIndex(0);
				else if (shotIndex >= screenshots.length) setShotIndex(screenshots.length - 1);
			}, [screenshots.length, shotIndex]);
			if (!hasOverview) return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("section", {
				className: OverviewView_module_css_default.empty,
				"data-overview-empty": "",
				children: [
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: OverviewView_module_css_default.emptyIcon,
						"aria-hidden": "true",
						children: [
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { className: OverviewView_module_css_default.emptyHex }),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { className: OverviewView_module_css_default.emptyHex }),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { className: OverviewView_module_css_default.emptyHex })
						]
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("h2", {
						className: OverviewView_module_css_default.emptyTitle,
						children: t("overview.noOverview")
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
						className: OverviewView_module_css_default.emptyBody,
						children: t("overview.noOverviewBody")
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
						type: "button",
						className: OverviewView_module_css_default.primaryButton,
						onClick: onGoBoard,
						children: t("overview.goBoard")
					})
				]
			});
			selectedWorker === "all" || workers.filter((member) => member.name === selectedWorker);
			const doneCount = workers.filter((member) => member.status === "done").length;
			const failedCount = workers.filter((member) => member.status === "failed").length;
			const runningWorkers = workers.filter((member) => member.status === "working" || member.status === "starting");
			const waitingWorkers = workers.filter((member) => member.status === "waiting");
			const activeWorkers = [...runningWorkers, ...waitingWorkers];
			const total = workers.length;
			const progress = total === 0 ? 0 : Math.round(doneCount / total * 100);
			const threads = plan.threads.map((thread) => {
				return {
					thread,
					members: thread.tasks.map((name) => workerByName.get(name)).filter((member) => member !== void 0).filter((member) => selectedWorker === "all" || member.name === selectedWorker)
				};
			}).filter((entry) => entry.members.length > 0 || selectedWorker === "all" && entry.thread.tasks.length === 0);
			const shots = screenshots;
			const currentShot = shots.length > 0 ? shots[Math.min(shotIndex, shots.length - 1)] : void 0;
			const shotUrl = (shot) => `${SWARM_API_PREFIX}/screenshot?sessionId=${encodeURIComponent(viewer.sessionId)}&id=${encodeURIComponent(shot.id)}`;
			const closeLightbox = () => {
				setLightbox(false);
			};
			const stepShot = (delta) => {
				if (shots.length === 0) return;
				setShotIndex((index) => (index + delta + shots.length) % shots.length);
			};
			(0, react.useEffect)(() => {
				if (!lightbox) return void 0;
				const onKey = (event) => {
					if (event.key === "Escape") {
						event.preventDefault();
						setLightbox(false);
					} else if (event.key === "ArrowLeft") {
						event.preventDefault();
						stepShot(-1);
					} else if (event.key === "ArrowRight") {
						event.preventDefault();
						stepShot(1);
					}
				};
				document.addEventListener("keydown", onKey);
				return () => {
					document.removeEventListener("keydown", onKey);
				};
			}, [lightbox, shots.length]);
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("section", {
				className: OverviewView_module_css_default.root,
				"data-overview": "",
				children: [
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: OverviewView_module_css_default.card,
						children: [
							/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
								className: OverviewView_module_css_default.cardKicker,
								children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: t("overview.goal") }), plan.phase !== void 0 && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
									className: OverviewView_module_css_default.phase,
									"data-phase": "",
									children: t("overview.phase", {
										label: plan.phase.label,
										index: plan.phase.index,
										total: plan.phase.total
									})
								})]
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("h2", {
								className: OverviewView_module_css_default.goalTitle,
								children: plan.goal.title
							}),
							plan.goal.line.trim() !== "" && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
								className: OverviewView_module_css_default.goalLine,
								children: plan.goal.line
							})
						]
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: OverviewView_module_css_default.card,
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
							className: OverviewView_module_css_default.cardHeader,
							children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
								className: OverviewView_module_css_default.cardKicker,
								children: t("overview.running")
							}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
								className: OverviewView_module_css_default.runningSummary,
								children: activeWorkers.length > 0 ? t("overview.runningCount", { n: activeWorkers.length }) : t("overview.noRunning")
							})] }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
								className: OverviewView_module_css_default.phaseChips,
								"aria-hidden": "true",
								children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
									className: OverviewView_module_css_default.pulseDot,
									"data-live": runningWorkers.length > 0 ? "" : void 0
								})
							})]
						}), activeWorkers.length > 0 ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
							className: OverviewView_module_css_default.runningList,
							children: activeWorkers.map((member) => /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
								className: OverviewView_module_css_default.runningRow,
								"data-running-member": member.name,
								children: [
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)(BeeTile, {
										name: member.name,
										mood: moodOf(member.status),
										size: "sm"
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
										className: OverviewView_module_css_default.runningText,
										children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
											className: OverviewView_module_css_default.runningName,
											children: [
												/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: member.name }),
												/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
													className: OverviewView_module_css_default.roleTag,
													children: member.role
												}),
												/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
													className: OverviewView_module_css_default.statusText,
													"data-status": member.status,
													children: statusLabel(member.status, t)
												})
											]
										}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
											className: OverviewView_module_css_default.runningTask,
											children: plan.tasks[member.name] ?? member.task
										})]
									}),
									onSelectMember !== void 0 && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
										type: "button",
										className: OverviewView_module_css_default.ghostButton,
										onClick: () => {
											onSelectMember(member.name);
										},
										"aria-label": `${t("overview.viewMember")}: ${member.name}`,
										children: t("overview.viewMember")
									})
								]
							}, member.name))
						}) : /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
							className: OverviewView_module_css_default.runningEmpty,
							children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
								className: OverviewView_module_css_default.runningEmptyTitle,
								children: t("overview.noRunning")
							}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", { children: t("overview.noRunningBody") })]
						})]
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: OverviewView_module_css_default.card,
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
							className: OverviewView_module_css_default.progressHead,
							children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
								className: OverviewView_module_css_default.cardKicker,
								children: t("overview.progress")
							}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
								className: OverviewView_module_css_default.progressTitle,
								children: t("overview.tasksDone", {
									done: doneCount,
									total
								})
							})] }), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
								className: OverviewView_module_css_default.progressNumbers,
								children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("strong", { children: [progress, "%"] }), failedCount > 0 && /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
									className: OverviewView_module_css_default.failedText,
									children: [
										failedCount,
										" ",
										t("status.failed")
									]
								})]
							})]
						}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
							className: OverviewView_module_css_default.progressTrack,
							role: "progressbar",
							"aria-label": t("overview.progress"),
							"aria-valuemin": 0,
							"aria-valuemax": 100,
							"aria-valuenow": progress,
							children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
								className: OverviewView_module_css_default.progressFill,
								style: { width: `${progress}%` }
							})
						})]
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: OverviewView_module_css_default.card,
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
							className: OverviewView_module_css_default.cardKicker,
							children: t("overview.threads")
						}), threads.length === 0 ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
							className: OverviewView_module_css_default.muted,
							children: t("overview.threadEmpty")
						}) : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
							className: OverviewView_module_css_default.threads,
							children: threads.map(({ thread, members: threadMembers }) => {
								const state = threadState(threadMembers);
								const doneInThread = threadMembers.filter((member) => member.status === "done").length;
								const totalInThread = threadMembers.length;
								const pct = totalInThread === 0 ? 0 : Math.round(doneInThread / totalInThread * 100);
								return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
									className: OverviewView_module_css_default.thread,
									"data-thread": thread.id,
									children: [
										/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
											className: OverviewView_module_css_default.threadHead,
											children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
												className: OverviewView_module_css_default.threadTitleWrap,
												children: [
													/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
														className: OverviewView_module_css_default.threadDot,
														"data-state": state,
														"aria-hidden": "true"
													}),
													/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
														className: OverviewView_module_css_default.threadTitle,
														children: thread.title
													}),
													/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
														className: OverviewView_module_css_default.threadState,
														children: threadLabel(state, t)
													})
												]
											}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
												className: OverviewView_module_css_default.threadCount,
												children: [
													doneInThread,
													"/",
													totalInThread
												]
											})]
										}),
										thread.goal !== void 0 && thread.goal.trim() !== "" && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
											className: OverviewView_module_css_default.threadGoal,
											children: thread.goal
										}),
										/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
											className: OverviewView_module_css_default.threadBar,
											"aria-hidden": "true",
											children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
												style: { width: `${pct}%` },
												"data-state": state
											})
										}),
										/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
											className: OverviewView_module_css_default.taskList,
											children: [threadMembers.length === 0 && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
												className: OverviewView_module_css_default.muted,
												children: t("overview.threadEmpty")
											}), threadMembers.map((member) => /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("button", {
												type: "button",
												className: OverviewView_module_css_default.taskRow,
												"data-task-member": member.name,
												onClick: () => {
													onSelectMember?.(member.name);
												},
												"aria-label": `${member.name} · ${statusLabel(member.status, t)}`,
												children: [
													/* @__PURE__ */ (0, react_jsx_runtime.jsx)(BeeTile, {
														name: member.name,
														mood: moodOf(member.status),
														size: "sm"
													}),
													/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
														className: OverviewView_module_css_default.taskText,
														children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
															className: OverviewView_module_css_default.taskName,
															children: [member.name, member.model !== void 0 && member.model !== "" && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
																className: OverviewView_module_css_default.modelTag,
																children: shortModel(member.model)
															})]
														}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
															className: OverviewView_module_css_default.taskBody,
															children: plan.tasks[member.name] ?? member.task
														})]
													}),
													/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
														className: OverviewView_module_css_default.taskStatus,
														"data-status": member.status,
														children: statusLabel(member.status, t)
													})
												]
											}, member.name))]
										})
									]
								}, thread.id);
							})
						})]
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: OverviewView_module_css_default.card,
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
							className: OverviewView_module_css_default.cardKicker,
							children: t("overview.team")
						}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
							className: OverviewView_module_css_default.teamRow,
							children: [coordinator !== void 0 && /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
								className: OverviewView_module_css_default.coordinator,
								children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(BeeTile, {
									name: coordinator.name,
									mood: "coordinator",
									size: "lg",
									showStatus: true,
									status: coordinator.status
								}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
									className: OverviewView_module_css_default.crewName,
									children: coordinator.name
								}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
									className: OverviewView_module_css_default.crewRole,
									children: t("overview.coordinator")
								})] })]
							}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
								className: OverviewView_module_css_default.crew,
								role: "group",
								"aria-label": t("overview.pickWorker"),
								children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
									type: "button",
									className: `${OverviewView_module_css_default.crewChip} ${selectedWorker === "all" ? OverviewView_module_css_default.crewChipActive : ""}`,
									"aria-pressed": selectedWorker === "all",
									onClick: () => {
										setSelectedWorker("all");
									},
									children: t("overview.allWorkers")
								}), workers.map((member) => /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("button", {
									type: "button",
									className: `${OverviewView_module_css_default.crewChip} ${OverviewView_module_css_default.crewMember} ${selectedWorker === member.name ? OverviewView_module_css_default.crewChipActive : ""}`,
									"aria-pressed": selectedWorker === member.name,
									onClick: () => {
										setSelectedWorker((previous) => previous === member.name ? "all" : member.name);
									},
									title: `${member.name} · ${member.role}`,
									children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(BeeTile, {
										name: member.name,
										mood: moodOf(member.status),
										size: "sm"
									}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: member.name })]
								}, member.name))]
							})]
						})]
					}),
					shots.length > 0 && currentShot !== void 0 && /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: OverviewView_module_css_default.card,
						"data-screenshot-reel": "",
						children: [
							/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
								className: OverviewView_module_css_default.reelHead,
								children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
									className: OverviewView_module_css_default.cardKicker,
									children: t("overview.screenshots")
								}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
									className: OverviewView_module_css_default.reelMeta,
									children: t("overview.screenshotOf", {
										index: shotIndex + 1,
										total: shots.length
									})
								})]
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
								type: "button",
								className: OverviewView_module_css_default.reelStage,
								onClick: () => {
									setLightbox(true);
								},
								"aria-label": t("overview.screenshotAlt", { index: shotIndex + 1 }),
								children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("img", {
									src: shotUrl(currentShot),
									alt: t("overview.screenshotAlt", { index: shotIndex + 1 })
								})
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
								className: OverviewView_module_css_default.reelControls,
								children: [
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
										type: "button",
										className: OverviewView_module_css_default.iconButton,
										onClick: () => {
											stepShot(-1);
										},
										"aria-label": t("graph.replayPrev"),
										children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(IconStepBack, { size: 14 })
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)("input", {
										className: OverviewView_module_css_default.reelRange,
										type: "range",
										min: 0,
										max: Math.max(0, shots.length - 1),
										value: Math.min(shotIndex, shots.length - 1),
										onChange: (event) => {
											setShotIndex(Number(event.target.value));
										},
										"aria-label": t("overview.screenshots")
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
										type: "button",
										className: OverviewView_module_css_default.iconButton,
										onClick: () => {
											stepShot(1);
										},
										"aria-label": t("graph.replayNext"),
										children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(IconStepForward, { size: 14 })
									})
								]
							}),
							currentShot.caption.trim() !== "" && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
								className: OverviewView_module_css_default.reelCaption,
								children: currentShot.caption
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
								className: OverviewView_module_css_default.reelTime,
								children: formatDateTime(currentShot.time, locale, now)
							})
						]
					}),
					lightbox && currentShot !== void 0 && typeof document !== "undefined" && (0, react_dom.createPortal)(/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: OverviewView_module_css_default.lightbox,
						role: "dialog",
						"aria-modal": "true",
						"aria-label": t("overview.screenshots"),
						onMouseDown: (event) => {
							if (event.target === event.currentTarget) closeLightbox();
						},
						children: [
							/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
								className: OverviewView_module_css_default.lightboxHeader,
								children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
									className: OverviewView_module_css_default.lightboxTitle,
									children: t("overview.screenshots")
								}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
									className: OverviewView_module_css_default.lightboxMeta,
									children: [
										t("overview.screenshotOf", {
											index: shotIndex + 1,
											total: shots.length
										}),
										" · ",
										formatDateTime(currentShot.time, locale, now)
									]
								})] }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
									type: "button",
									className: OverviewView_module_css_default.lightboxClose,
									onClick: closeLightbox,
									"aria-label": t("action.close"),
									autoFocus: true,
									children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(IconClose, { size: 16 })
								})]
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
								className: OverviewView_module_css_default.lightboxStage,
								children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("img", {
									src: shotUrl(currentShot),
									alt: t("overview.screenshotAlt", { index: shotIndex + 1 })
								})
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
								className: OverviewView_module_css_default.lightboxFooter,
								children: [
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
										type: "button",
										className: OverviewView_module_css_default.lightboxButton,
										onClick: () => {
											stepShot(-1);
										},
										"aria-label": t("graph.replayPrev"),
										children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(IconStepBack, { size: 15 })
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
										className: OverviewView_module_css_default.lightboxCaption,
										children: currentShot.caption
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
										type: "button",
										className: OverviewView_module_css_default.lightboxButton,
										onClick: () => {
											stepShot(1);
										},
										"aria-label": t("graph.replayNext"),
										children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(IconStepForward, { size: 15 })
									})
								]
							})
						]
					}), document.body)
				]
			});
		}
		/** Encode one provider/model route as a native select value. */
		function encodeRouteValue(route) {
			return `${route.provider} ${route.model}`;
		}
		/** Decode a select value back into a route; the inherit sentinel yields undefined. */
		function decodeRouteValue(value) {
			if (value === "") return void 0;
			const separator = value.indexOf("\0");
			if (separator <= 0 || separator === value.length - 1) return void 0;
			const route = {
				provider: value.slice(0, separator),
				model: value.slice(separator + 1)
			};
			return isSwarmModelRoute(route) ? route : void 0;
		}
		/** Build a complete draft map: every role defaults to inherit. */
		function valuesFromRoutes(routes, roleKeys = SWARM_ROLE_KEYS) {
			const values = {};
			for (const key of SWARM_ROLE_KEYS) values[key] = "";
			for (const key of roleKeys) {
				const route = routes[key];
				if (route !== void 0) values[key] = encodeRouteValue(route);
			}
			return values;
		}
		/** Build the per-role reasoning-effort draft: every role defaults to the model default. */
		function effortsFromRoutes(routes, roleKeys = SWARM_ROLE_KEYS) {
			const efforts = {};
			for (const key of SWARM_ROLE_KEYS) efforts[key] = "";
			for (const key of roleKeys) {
				const route = routes[key];
				if (route !== void 0) efforts[key] = route.reasoningEffort ?? "";
			}
			return efforts;
		}
		/** Build the `roles` payload from select values; inherit / empty entries are omitted. */
		function routesFromValues(values, effortValues = {}, roleKeys = SWARM_ROLE_KEYS) {
			const routes = {};
			for (const key of roleKeys) {
				const value = values[key];
				if (value === void 0 || value === "") continue;
				const route = decodeRouteValue(value);
				if (route === void 0) continue;
				const effort = effortValues[key]?.trim();
				routes[key] = effort !== void 0 && effort.length > 0 ? {
					...route,
					reasoningEffort: effort
				} : route;
			}
			return routes;
		}
		/** Resolve the exact DSH catalog model for a route, or undefined when it is unavailable. */
		function catalogModelFor(catalog, route) {
			if (catalog === null) return void 0;
			return catalog.groups.find((group) => group.id === route.provider)?.models.find((model) => model.id === route.model);
		}
		/** Whether one DSH catalog group/model currently exposes this exact route. */
		function catalogHasRoute(catalog, route) {
			return catalogModelFor(catalog, route) !== void 0;
		}
		/** Reasoning efforts DSH reports for one route; empty when unavailable or not reasoning-capable. */
		function modelEfforts(catalog, route) {
			if (route === void 0) return [];
			return catalogModelFor(catalog, route)?.reasoning?.efforts ?? [];
		}
		/** Whether a route offers an explicit effort value; the empty default value is always allowed. */
		function effortAvailable(catalog, route, effort) {
			if (effort === "") return true;
			return modelEfforts(catalog, route).some((option) => option.id === effort);
		}
		/** Keep a chosen effort when the newly selected route still offers it; otherwise use the model default. */
		function reconcileEffort(catalog, route, effort) {
			if (route === void 0 || effort === "") return "";
			return effortAvailable(catalog, route, effort) ? effort : "";
		}
		/** Resolve a select value against the catalog: inherit, valid, or unavailable. */
		function describeChoice(value, catalog) {
			const route = decodeRouteValue(value);
			if (route === void 0) return {
				route: void 0,
				unavailable: false
			};
			return {
				route,
				unavailable: !catalogHasRoute(catalog, route)
			};
		}
		/** Provider-grouped options for the native select (empty when the catalog is unavailable). */
		function buildSelectGroups(catalog) {
			if (catalog === null) return [];
			return catalog.groups.map((group) => ({
				id: group.id,
				name: group.name,
				options: group.models.map((model) => ({
					value: encodeRouteValue({
						provider: group.id,
						model: model.id
					}),
					label: model.name,
					...model.description === void 0 ? {} : { description: model.description }
				}))
			}));
		}
		/** Flagged, disabled option text for a saved route missing from the catalog. */
		function formatUnavailableOption(route, unavailableLabel) {
			return `⚠ ${modelSelectionLabel(route)} — ${unavailableLabel}`;
		}
		/** True when the draft differs from the persisted routes for any rendered role. */
		function isRoleRoutesDirty(draft, saved, roleKeys = SWARM_ROLE_KEYS) {
			return roleKeys.some((key) => {
				const left = draft[key];
				const right = saved[key];
				if (left === void 0 || right === void 0) return left !== right;
				return !sameModelRoute(left, right);
			});
		}
		/**
		* Draft roles whose non-inherit route is absent from the catalog. With an
		* unavailable catalog the caller blocks saving anyway, so this returns [].
		*/
		function invalidRoleKeys(routes, catalog, roleKeys = SWARM_ROLE_KEYS) {
			if (catalog === null) return [];
			return roleKeys.filter((key) => {
				const route = routes[key];
				if (route === void 0) return false;
				if (!catalogHasRoute(catalog, route)) return true;
				return route.reasoningEffort !== void 0 && !effortAvailable(catalog, route, route.reasoningEffort);
			});
		}
		// \0dsh-css:src/client/SettingsView.module.css.mjs
		const css$4 = ".swarm-SettingsView-module_root{min-width:0;color:var(--sw-fg,#1d1f21);font-family:var(--sw-font,system-ui, -apple-system, \"Segoe UI\", \"PingFang SC\", \"Microsoft YaHei\", sans-serif);flex-direction:column;gap:10px;font-size:13px;display:flex;container:swarm/inline-size}.swarm-SettingsView-module_presets,.swarm-SettingsView-module_preferences{background:var(--sw-card);border:1px solid var(--sw-card-border);border-radius:10px;gap:9px;min-width:0;margin:0;padding:12px;display:grid}.swarm-SettingsView-module_preferences summary,.swarm-SettingsView-module_presets legend{font-size:12px;font-weight:600}.swarm-SettingsView-module_preferences summary{cursor:pointer}.swarm-SettingsView-module_preferences .swarm-SettingsView-module_presets{border:none;padding:10px 0 0;font-size:12px}.swarm-SettingsView-module_line{grid-template-columns:minmax(0,1fr) auto;gap:8px;display:grid}.swarm-SettingsView-module_presets .swarm-SettingsView-module_select{box-sizing:border-box;width:100%;min-width:0}.swarm-SettingsView-module_header{flex-direction:column;gap:4px;min-width:0;display:flex}.swarm-SettingsView-module_title{color:var(--sw-fg,#1d1f21);margin:0;font-size:14px;font-weight:600;line-height:20px}.swarm-SettingsView-module_note{color:var(--sw-fg-muted,#5d676f);overflow-wrap:anywhere;margin:0;font-size:11.5px;line-height:1.55}.swarm-SettingsView-module_stateCard{border:1px solid var(--sw-card-border,#00000014);background:var(--sw-card,#fff);color:var(--sw-fg-muted,#5d676f);border-radius:10px;align-items:center;gap:8px;padding:14px;font-size:12px;line-height:1.5;display:flex}.swarm-SettingsView-module_loadingDot{background:var(--sw-fg-faint,#9da5ab);border-radius:50%;flex:none;width:6px;height:6px;animation:1.4s ease-in-out infinite swarm-SettingsView-module_swarm-settings-pulse}.swarm-SettingsView-module_errorCard{border:1px solid color-mix(in srgb, var(--sw-error,#cb3d3d) 35%, var(--sw-card-border,#00000014));background:color-mix(in srgb, var(--sw-error,#cb3d3d) 6%, var(--sw-card,#fff));border-radius:10px;flex-direction:column;gap:8px;padding:12px 14px;display:flex}.swarm-SettingsView-module_errorText{color:var(--sw-error,#cb3d3d);overflow-wrap:anywhere;margin:0;font-size:12px;line-height:1.55}.swarm-SettingsView-module_errorActions{flex-wrap:wrap;gap:6px;display:flex}.swarm-SettingsView-module_leadCard{border:1px solid var(--sw-card-border,#00000014);background:var(--sw-card,#fff);border-radius:10px;flex-direction:column;gap:4px;padding:10px 12px;display:flex}.swarm-SettingsView-module_leadModel{color:var(--sw-fg,#1d1f21);font-variant-numeric:tabular-nums;overflow-wrap:anywhere;margin:0;font-size:12px;font-weight:550;line-height:1.5}.swarm-SettingsView-module_scopeNote{color:var(--sw-fg-muted,#5d676f);overflow-wrap:anywhere;margin:0;font-size:11.5px;line-height:1.55}.swarm-SettingsView-module_warning{border:1px solid color-mix(in srgb, var(--sw-warning,#bca136) 38%, var(--sw-border,#0000001a));background:color-mix(in srgb, var(--sw-warning,#bca136) 8%, var(--sw-card,#fff));color:var(--sw-fg-2,#3d4348);border-radius:10px;flex-direction:column;gap:4px;padding:10px 12px;font-size:11.5px;line-height:1.55;display:flex}.swarm-SettingsView-module_warningTitle{color:var(--sw-fg,#1d1f21);margin:0;font-size:11.5px;font-weight:600;line-height:1.5}.swarm-SettingsView-module_warningText{overflow-wrap:anywhere;margin:0}.swarm-SettingsView-module_warningDetail{color:var(--sw-fg-muted,#5d676f);overflow-wrap:anywhere;margin:0}.swarm-SettingsView-module_failureList{overflow-wrap:anywhere;flex-direction:column;gap:2px;margin:0;padding-left:16px;display:flex}.swarm-SettingsView-module_roleList{flex-direction:column;gap:8px;min-width:0;display:flex}.swarm-SettingsView-module_roleCard{border:1px solid var(--sw-card-border,#00000014);background:var(--sw-card,#fff);border-radius:10px;flex-direction:column;gap:6px;min-width:0;padding:10px 12px;display:flex}.swarm-SettingsView-module_roleInfo{min-width:0}.swarm-SettingsView-module_roleTitle{color:var(--sw-fg,#1d1f21);cursor:pointer;margin:0;font-size:13px;font-weight:600;line-height:20px;display:block}.swarm-SettingsView-module_roleDesc{color:var(--sw-fg-muted,#5d676f);overflow-wrap:anywhere;margin:2px 0 0;font-size:11.5px;line-height:1.5}.swarm-SettingsView-module_roleControl{grid-template-columns:minmax(0,1fr) minmax(124px,150px);align-items:center;gap:10px;min-width:0;display:grid}.swarm-SettingsView-module_select{border:1px solid var(--sw-border,#0000001a);background:var(--sw-field,#0000000a);width:100%;min-width:0;height:34px;color:var(--sw-fg,#1d1f21);font:inherit;cursor:pointer;box-sizing:border-box;border-radius:8px;padding:0 8px;font-size:12px;line-height:1.2}.swarm-SettingsView-module_effortSelect{text-overflow:ellipsis;min-width:0;overflow:hidden}.swarm-SettingsView-module_select:hover:not(:disabled){border-color:color-mix(in srgb, var(--sw-primary,#007acc) 40%, var(--sw-border,#0000001a))}.swarm-SettingsView-module_select:focus-visible{outline:2px solid color-mix(in srgb, var(--sw-primary,#007acc) 70%, transparent);outline-offset:2px}.swarm-SettingsView-module_select:disabled{opacity:.62;cursor:default}.swarm-SettingsView-module_effective{color:var(--sw-fg-muted,#5d676f);font-variant-numeric:tabular-nums;overflow-wrap:anywhere;margin:0;font-size:11.5px;line-height:1.5}.swarm-SettingsView-module_roleNote{color:var(--sw-fg-faint,#9da5ab);overflow-wrap:anywhere;margin:0;font-size:10.5px;line-height:1.5}.swarm-SettingsView-module_footer{flex-direction:column;gap:6px;min-width:0;padding-top:2px;display:flex}.swarm-SettingsView-module_actions{flex-wrap:wrap;align-items:center;gap:6px 8px;min-width:0;display:flex}.swarm-SettingsView-module_primaryButton,.swarm-SettingsView-module_secondaryButton{height:32px;font:inherit;white-space:nowrap;cursor:pointer;border-radius:7px;justify-content:center;align-items:center;gap:4px;padding:0 12px;font-size:12px;font-weight:550;line-height:1;transition:background-color .15s,border-color .15s,filter .15s;display:inline-flex}.swarm-SettingsView-module_primaryButton{background:var(--sw-primary,#007acc);color:#fff;border:none}.swarm-SettingsView-module_primaryButton:hover:not(:disabled){filter:brightness(1.06)}.swarm-SettingsView-module_secondaryButton{border:1px solid var(--sw-border,#0000001a);color:var(--sw-fg-2,#3d4348);background:0 0;padding:0 10px;font-weight:500}.swarm-SettingsView-module_secondaryButton:hover:not(:disabled){background:var(--sw-fill,#0000000f);color:var(--sw-fg,#1d1f21)}.swarm-SettingsView-module_primaryButton:disabled,.swarm-SettingsView-module_secondaryButton:disabled{opacity:.45;cursor:default}.swarm-SettingsView-module_primaryButton:focus-visible,.swarm-SettingsView-module_secondaryButton:focus-visible{outline:2px solid color-mix(in srgb, var(--sw-primary,#007acc) 70%, transparent);outline-offset:2px}.swarm-SettingsView-module_status{color:var(--sw-fg-muted,#5d676f);overflow-wrap:anywhere;font-size:11.5px;line-height:16px}.swarm-SettingsView-module_status[data-settings-status=saved]{color:var(--sw-success,#63984f);font-weight:550}.swarm-SettingsView-module_status[data-settings-status=saving]{color:var(--sw-fg-2,#3d4348)}.swarm-SettingsView-module_status[data-settings-status=failed]{color:var(--sw-error,#cb3d3d);font-weight:550}.swarm-SettingsView-module_saveError{color:var(--sw-error,#cb3d3d);overflow-wrap:anywhere;margin:0;font-size:11.5px;line-height:1.5}.swarm-SettingsView-module_updatedAt{color:var(--sw-fg-faint,#9da5ab);font-variant-numeric:tabular-nums;margin:0;font-size:10.5px;line-height:1.5}@keyframes swarm-SettingsView-module_swarm-settings-pulse{0%,to{opacity:.35}50%{opacity:1}}@container swarm (width>=600px){.swarm-SettingsView-module_roleCard{grid-template-columns:minmax(0,1fr) minmax(300px,420px);align-items:start;gap:4px 16px;display:grid}.swarm-SettingsView-module_roleInfo{grid-area:1/1}.swarm-SettingsView-module_roleControl{grid-area:1/2;align-self:center}.swarm-SettingsView-module_effective{grid-area:2/1/auto/-1}}@container swarm (width<=430px){.swarm-SettingsView-module_leadCard,.swarm-SettingsView-module_warning,.swarm-SettingsView-module_roleCard,.swarm-SettingsView-module_errorCard,.swarm-SettingsView-module_stateCard{padding:9px 10px}.swarm-SettingsView-module_actions{gap:6px}.swarm-SettingsView-module_primaryButton,.swarm-SettingsView-module_secondaryButton{height:30px;padding:0 9px;font-size:11.5px}.swarm-SettingsView-module_select{height:32px}.swarm-SettingsView-module_roleControl{grid-template-columns:minmax(0,1fr) minmax(120px,148px);gap:10px}}@media (prefers-reduced-motion:reduce){.swarm-SettingsView-module_loadingDot{animation:none}.swarm-SettingsView-module_primaryButton,.swarm-SettingsView-module_secondaryButton{transition:none}}";
		const tagId$4 = "dsh-agyswarmplus/SettingsView.module.css";
		if (typeof document !== "undefined") {
			const selector = "style[data-plugin-css=" + JSON.stringify(tagId$4) + "]";
			let tag = document.querySelector(selector);
			if (tag === null) {
				tag = document.createElement("style");
				tag.dataset.plugin = "dsh-agyswarmplus";
				tag.dataset.pluginCss = tagId$4;
				document.head.appendChild(tag);
			}
			if (tag.textContent !== css$4) tag.textContent = css$4;
		}
		var SettingsView_module_css_default = {
			"actions": "swarm-SettingsView-module_actions",
			"effective": "swarm-SettingsView-module_effective",
			"effortSelect": "swarm-SettingsView-module_effortSelect",
			"errorActions": "swarm-SettingsView-module_errorActions",
			"errorCard": "swarm-SettingsView-module_errorCard",
			"errorText": "swarm-SettingsView-module_errorText",
			"failureList": "swarm-SettingsView-module_failureList",
			"footer": "swarm-SettingsView-module_footer",
			"header": "swarm-SettingsView-module_header",
			"leadCard": "swarm-SettingsView-module_leadCard",
			"leadModel": "swarm-SettingsView-module_leadModel",
			"line": "swarm-SettingsView-module_line",
			"loadingDot": "swarm-SettingsView-module_loadingDot",
			"note": "swarm-SettingsView-module_note",
			"preferences": "swarm-SettingsView-module_preferences",
			"presets": "swarm-SettingsView-module_presets",
			"primaryButton": "swarm-SettingsView-module_primaryButton",
			"roleCard": "swarm-SettingsView-module_roleCard",
			"roleControl": "swarm-SettingsView-module_roleControl",
			"roleDesc": "swarm-SettingsView-module_roleDesc",
			"roleInfo": "swarm-SettingsView-module_roleInfo",
			"roleList": "swarm-SettingsView-module_roleList",
			"roleNote": "swarm-SettingsView-module_roleNote",
			"roleTitle": "swarm-SettingsView-module_roleTitle",
			"root": "swarm-SettingsView-module_root",
			"saveError": "swarm-SettingsView-module_saveError",
			"scopeNote": "swarm-SettingsView-module_scopeNote",
			"secondaryButton": "swarm-SettingsView-module_secondaryButton",
			"select": "swarm-SettingsView-module_select",
			"stateCard": "swarm-SettingsView-module_stateCard",
			"status": "swarm-SettingsView-module_status",
			"swarm-settings-pulse": "swarm-SettingsView-module_swarm-settings-pulse",
			"title": "swarm-SettingsView-module_title",
			"updatedAt": "swarm-SettingsView-module_updatedAt",
			"warning": "swarm-SettingsView-module_warning",
			"warningDetail": "swarm-SettingsView-module_warningDetail",
			"warningText": "swarm-SettingsView-module_warningText",
			"warningTitle": "swarm-SettingsView-module_warningTitle"
		};
		// src/client/SettingsView.tsx
		/**
		* Per-role model settings.
		*
		* Each Swarm role either inherits the lead's current session model or names
		* one route from DSH's own live catalog (`modelController`). The plugin keeps
		* no provider/model list of its own: providers come from `catalog.groups` and
		* the `inherited` route in the Host response. Changes are validated by the
		* Host against the same catalog and only affect the next `swarm_start`.
		*/
		const ROLE_TITLE_KEYS = {
			"swarm-leader": "settings.role.swarm-leader.title",
			researcher: "settings.role.researcher.title",
			implementer: "settings.role.implementer.title",
			verifier: "settings.role.verifier.title",
			reviewer: "settings.role.reviewer.title",
			scribe: "settings.role.scribe.title",
			general: "settings.role.general.title"
		};
		const ROLE_DESCRIPTION_KEYS = {
			"swarm-leader": "settings.role.swarm-leader.description",
			researcher: "settings.role.researcher.description",
			implementer: "settings.role.implementer.description",
			verifier: "settings.role.verifier.description",
			reviewer: "settings.role.reviewer.description",
			scribe: "settings.role.scribe.description",
			general: "settings.role.general.description"
		};
		function isAbortError(error) {
			return typeof error === "object" && error !== null && "name" in error && error.name === "AbortError";
		}
		function errorDetail(error) {
			if (error instanceof Error && error.message.trim() !== "") return error.message;
			if (typeof error === "string" && error.trim() !== "") return error;
			return "unknown error";
		}
		/** Settings tab body: DSH catalog-backed per-role model selection. */
		function SettingsView({ sessionId, store, t, locale }) {
			const uid = (0, react.useId)().replace(/[^a-zA-Z0-9_-]/g, "");
			const [phase, setPhase] = (0, react.useState)("loading");
			const [response, setResponse] = (0, react.useState)(null);
			const [draft, setDraft] = (0, react.useState)(() => valuesFromRoutes({}));
			const [draftEffort, setDraftEffort] = (0, react.useState)(() => effortsFromRoutes({}));
			const [loadError, setLoadError] = (0, react.useState)(null);
			const [saveState, setSaveState] = (0, react.useState)("idle");
			const [saveError, setSaveError] = (0, react.useState)(null);
			const [options, setOptions] = (0, react.useState)({});
			const [preset, setPreset] = (0, react.useState)("");
			const [name, setName] = (0, react.useState)("");
			const zh = locale.startsWith("zh");
			const patch = (changes) => {
				setOptions((previous) => ({
					...previous,
					...changes
				}));
				setSaveState("idle");
				setSaveError(null);
			};
			const [reloadKey, setReloadKey] = (0, react.useState)(0);
			const mountedRef = (0, react.useRef)(true);
			const sessionIdRef = (0, react.useRef)(sessionId);
			sessionIdRef.current = sessionId;
			const loadRequestRef = (0, react.useRef)(0);
			const saveRequestRef = (0, react.useRef)(0);
			(0, react.useEffect)(() => {
				mountedRef.current = true;
				const controller = new AbortController();
				const requestId = loadRequestRef.current + 1;
				loadRequestRef.current = requestId;
				saveRequestRef.current += 1;
				setPhase("loading");
				setResponse(null);
				setLoadError(null);
				setSaveState("idle");
				setSaveError(null);
				setDraft(valuesFromRoutes({}));
				setDraftEffort(effortsFromRoutes({}));
				(async () => {
					try {
						const next = await store.loadSettings(controller.signal);
						if (!mountedRef.current || requestId !== loadRequestRef.current || controller.signal.aborted) return;
						const nextKeys = next.roleKeys.length > 0 ? next.roleKeys : SWARM_ROLE_KEYS;
						setResponse(next);
						setOptions(next.settings);
						setPreset("");
						setName("");
						setDraft(valuesFromRoutes(next.settings.roles, nextKeys));
						setDraftEffort(effortsFromRoutes(next.settings.roles, nextKeys));
						setPhase("ready");
					} catch (error) {
						if (controller.signal.aborted || isAbortError(error)) return;
						if (!mountedRef.current || requestId !== loadRequestRef.current) return;
						setLoadError(errorDetail(error));
						setPhase("error");
					}
				})();
				return () => {
					controller.abort();
				};
			}, [
				store,
				sessionId,
				reloadKey
			]);
			(0, react.useEffect)(() => {
				mountedRef.current = true;
				return () => {
					mountedRef.current = false;
				};
			}, []);
			const roleKeys = (0, react.useMemo)(() => {
				const keys = response?.roleKeys;
				return keys !== void 0 && keys.length > 0 ? keys : SWARM_ROLE_KEYS;
			}, [response]);
			const presets = options.presets ?? [];
			const savedRoutes = presets.find((item) => item.name === preset)?.roles ?? response?.settings.roles ?? {};
			const catalog = response?.catalog ?? null;
			const catalogError = response?.catalogError;
			const inherited = response?.inherited ?? null;
			const inheritedLabel = inherited !== null ? modelRouteLabel(inherited) : t("common.unknown");
			const selectGroups = (0, react.useMemo)(() => buildSelectGroups(catalog), [catalog]);
			const draftRoutes = (0, react.useMemo)(() => routesFromValues(draft, draftEffort, roleKeys), [
				draft,
				draftEffort,
				roleKeys
			]);
			const roleDirty = isRoleRoutesDirty(draftRoutes, savedRoutes, roleKeys);
			const dirty = roleDirty || JSON.stringify(options) !== JSON.stringify(response?.settings ?? {});
			const choose = (key, routes) => {
				setPreset(key);
				setDraft(valuesFromRoutes(routes, roleKeys));
				setDraftEffort(effortsFromRoutes(routes, roleKeys));
				setSaveState("idle");
				setSaveError(null);
			};
			const newName = name.trim().normalize("NFC");
			const duplicate = presets.some((p) => p.name.toLowerCase() === newName.toLowerCase());
			const createPreset = () => {
				patch({ presets: [...presets, {
					name: newName,
					roles: draftRoutes
				}] });
				choose(newName, draftRoutes);
				setName("");
			};
			const invalid = (0, react.useMemo)(() => invalidRoleKeys(draftRoutes, catalog, roleKeys), [
				draftRoutes,
				catalog,
				roleKeys
			]);
			const allInherit = roleKeys.every((key) => draft[key] === "");
			const saving = saveState === "saving";
			const catalogUsable = catalog !== null;
			const canSave = phase === "ready" && response !== null && catalogUsable && !saving && dirty && invalid.length === 0;
			const canInheritAll = phase === "ready" && catalogUsable && !saving && !allInherit;
			const canReset = phase === "ready" && !saving && dirty;
			const updatedAt = response?.settings.updatedAt;
			const statusValue = phase === "loading" ? "loading" : phase === "error" ? "failed" : saveState;
			const statusText = saveState === "saving" ? t("settings.saving") : saveState === "saved" ? t("settings.saved") : saveState === "failed" ? t("settings.saveFailed") : dirty ? t("settings.dirty") : "";
			const roleTitle = (key) => t(ROLE_TITLE_KEYS[key]);
			const roleDescription = (key) => t(ROLE_DESCRIPTION_KEYS[key]);
			const inheritedEffortName = inherited?.reasoningEffort === void 0 ? void 0 : catalogModelFor(catalog, inherited)?.reasoning?.efforts.find((effort) => effort.id === inherited.reasoningEffort)?.name ?? inherited.reasoningEffort;
			const inheritedSelection = inheritedEffortName === void 0 ? inheritedLabel : `${inheritedLabel} · ${t("settings.effortEffective", { effort: inheritedEffortName })}`;
			const inheritOption = inherited !== null ? t("settings.inheritOption", { route: inheritedSelection }) : t("settings.inheritOptionNoRoute");
			const staleRoutes = invalid.map((key) => {
				const route = draftRoutes[key];
				return route === void 0 ? roleTitle(key) : `${roleTitle(key)} (${modelSelectionLabel(route)})`;
			}).join(" · ");
			const changeRole = (key, value) => {
				setDraft((previous) => ({
					...previous,
					[key]: value
				}));
				setDraftEffort((previous) => ({
					...previous,
					[key]: reconcileEffort(catalog, decodeRouteValue(value), previous[key] ?? "")
				}));
				if (saveState !== "idle") setSaveState("idle");
				if (saveError !== null) setSaveError(null);
			};
			const changeEffort = (key, value) => {
				setDraftEffort((previous) => ({
					...previous,
					[key]: value
				}));
				if (saveState !== "idle") setSaveState("idle");
				if (saveError !== null) setSaveError(null);
			};
			const inheritAll = () => {
				if (!canInheritAll) return;
				setDraft(valuesFromRoutes({}, roleKeys));
				setDraftEffort(effortsFromRoutes({}, roleKeys));
				if (saveState !== "idle") setSaveState("idle");
				if (saveError !== null) setSaveError(null);
			};
			const resetDraft = () => {
				if (response === null || saving) return;
				setOptions(response.settings);
				setPreset("");
				setName("");
				setDraft(valuesFromRoutes(response.settings.roles, roleKeys));
				setDraftEffort(effortsFromRoutes(response.settings.roles, roleKeys));
				setSaveState("idle");
				setSaveError(null);
			};
			const save = async () => {
				if (!canSave || response === null || catalog === null) return;
				const sessionAtStart = sessionIdRef.current;
				const requestId = saveRequestRef.current + 1;
				saveRequestRef.current = requestId;
				setSaveState("saving");
				setSaveError(null);
				try {
					const next = await store.saveSettings(preset ? response.settings.roles : draftRoutes, {
						...options,
						presets: presets.map((item) => item.name === preset ? {
							...item,
							roles: draftRoutes
						} : item)
					});
					if (!mountedRef.current || requestId !== saveRequestRef.current || sessionIdRef.current !== sessionAtStart) return;
					const nextKeys = next.roleKeys.length > 0 ? next.roleKeys : SWARM_ROLE_KEYS;
					setResponse(next);
					setOptions(next.settings);
					const routes = next.settings.presets?.find((p) => p.name === preset)?.roles ?? next.settings.roles;
					setDraft(valuesFromRoutes(routes, nextKeys));
					setDraftEffort(effortsFromRoutes(routes, nextKeys));
					setSaveState("saved");
				} catch (error) {
					if (!mountedRef.current || requestId !== saveRequestRef.current || sessionIdRef.current !== sessionAtStart) return;
					setSaveError(errorDetail(error));
					setSaveState("failed");
				}
			};
			const retry = () => {
				setReloadKey((value) => value + 1);
			};
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("section", {
				className: SettingsView_module_css_default.root,
				"data-settings-view": "",
				"data-settings-state": phase,
				"data-settings-status": statusValue,
				"data-settings-dirty": phase === "ready" ? dirty ? "true" : "false" : void 0,
				children: [
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("header", {
						className: SettingsView_module_css_default.header,
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("h2", {
							className: SettingsView_module_css_default.title,
							children: t("settings.title")
						}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
							className: SettingsView_module_css_default.note,
							children: t("settings.note")
						})]
					}),
					phase === "loading" && /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: SettingsView_module_css_default.stateCard,
						role: "status",
						"aria-live": "polite",
						"data-settings-loading": "",
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
							className: SettingsView_module_css_default.loadingDot,
							"aria-hidden": "true"
						}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: t("settings.loading") })]
					}),
					phase === "error" && /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: SettingsView_module_css_default.errorCard,
						role: "alert",
						"data-settings-error": "",
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("p", {
							className: SettingsView_module_css_default.errorText,
							children: [t("settings.loadError"), loadError !== null && loadError !== "" ? `: ${loadError}` : ""]
						}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
							className: SettingsView_module_css_default.errorActions,
							children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("button", {
								type: "button",
								className: SettingsView_module_css_default.secondaryButton,
								onClick: retry,
								"data-settings-retry": "",
								children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(IconRefresh, { size: 13 }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: t("settings.retry") })]
							})
						})]
					}),
					phase === "ready" && response !== null && /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [
						/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("fieldset", {
							className: SettingsView_module_css_default.presets,
							disabled: saving,
							children: [
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)("legend", { children: zh ? "团队预设模板" : "Team presets" }),
								/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
									className: SettingsView_module_css_default.line,
									children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("select", {
										className: SettingsView_module_css_default.select,
										"aria-label": zh ? "编辑模板" : "Edit preset",
										value: preset,
										disabled: roleDirty,
										onChange: (e) => {
											const key = e.target.value;
											choose(key, presets.find((p) => p.name === key)?.roles ?? response.settings.roles);
										},
										children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("option", {
											value: "",
											children: zh ? "默认团队" : "Default team"
										}), presets.map((p) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)("option", {
											value: p.name,
											children: p.name
										}, p.name))]
									}), preset && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
										type: "button",
										className: SettingsView_module_css_default.secondaryButton,
										onClick: () => {
											patch({ presets: presets.filter((p) => p.name !== preset) });
											choose("", response.settings.roles);
										},
										children: zh ? "删除模板" : "Delete preset"
									})]
								}),
								/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
									className: SettingsView_module_css_default.line,
									children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("input", {
										className: SettingsView_module_css_default.select,
										value: name,
										maxLength: 40,
										onChange: (e) => setName(e.target.value),
										placeholder: zh ? "新模板名，例如 轻量组" : "New preset name",
										"aria-label": zh ? "新模板名" : "New preset name"
									}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
										type: "button",
										className: SettingsView_module_css_default.secondaryButton,
										disabled: !newName || duplicate || presets.length >= 32,
										onClick: createPreset,
										children: zh ? "复制为新模板" : "Duplicate as preset"
									})]
								}),
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
									className: SettingsView_module_css_default.note,
									children: duplicate ? zh ? "已有同名模板" : "Name already in use" : preset ? zh ? "下方只编辑此模板的模型。保存后可说“用" + preset + "模板检查文档”。" : "Save and use /swarm --preset \"" + preset + "\" Review docs" : zh ? "复制下方七个角色的配置，编辑后点保存。切换前请先保存或重置。" : "Copy all seven roles. Save or reset changes before switching."
								})
							]
						}),
						/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("details", {
							className: SettingsView_module_css_default.preferences,
							children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("summary", { children: zh ? "通信与资源 · 所有团队" : "Communication & resources · All teams" }), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("fieldset", {
								disabled: saving,
								className: SettingsView_module_css_default.presets,
								children: [
									/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("label", { children: [zh ? "通信模式" : "Communication", /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("select", {
										className: SettingsView_module_css_default.select,
										value: options.communication ?? "economy",
										onChange: (e) => patch({ communication: e.target.value }),
										children: [
											/* @__PURE__ */ (0, react_jsx_runtime.jsx)("option", {
												value: "economy",
												children: zh ? "节省 · 决策与异常" : "Economy · Decisions and issues"
											}),
											/* @__PURE__ */ (0, react_jsx_runtime.jsx)("option", {
												value: "balanced",
												children: zh ? "均衡 · 增加里程碑" : "Balanced · Include milestones"
											}),
											/* @__PURE__ */ (0, react_jsx_runtime.jsx)("option", {
												value: "realtime",
												children: zh ? "实时 · 所有定向通知" : "Real time · All directed posts"
											})
										]
									})] }),
									/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("label", { children: [zh ? "协调与里程碑合并秒数（0 关闭）" : "Merge window in seconds (0 disables)", /* @__PURE__ */ (0, react_jsx_runtime.jsx)("input", {
										type: "number",
										min: 0,
										max: 120,
										className: SettingsView_module_css_default.select,
										value: options.mergeSeconds ?? 15,
										onChange: (e) => patch({ mergeSeconds: Number(e.target.value) })
									})] }),
									/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("label", { children: [zh ? "临时目录偏好" : "Preferred temporary directory", /* @__PURE__ */ (0, react_jsx_runtime.jsx)("input", {
										className: SettingsView_module_css_default.select,
										value: options.tempDir ?? "",
										placeholder: zh ? "自动选择" : "Automatic",
										onChange: (e) => patch({ tempDir: e.target.value })
									})] }),
									/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("label", { children: [
										/* @__PURE__ */ (0, react_jsx_runtime.jsx)("input", {
											type: "checkbox",
											checked: options.reuseMembers !== false,
											onChange: (e) => patch({ reuseMembers: e.target.checked })
										}),
										" ",
										zh ? "返工优先复用原成员" : "Prefer existing workers for revisions"
									] }),
									/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("label", { children: [
										/* @__PURE__ */ (0, react_jsx_runtime.jsx)("input", {
											type: "checkbox",
											checked: options.trackUsage !== false,
											onChange: (e) => patch({ trackUsage: e.target.checked })
										}),
										" ",
										zh ? "记录模型用量与通知次数" : "Track usage and notifications"
									] })
								]
							})]
						}),
						/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
							className: SettingsView_module_css_default.leadCard,
							children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
								className: SettingsView_module_css_default.leadModel,
								"data-inherit-value": inherited !== null ? modelSelectionLabel(inherited) : "",
								children: inherited !== null ? t("settings.leadModel", { route: inheritedSelection }) : t("settings.leadModelUnknown")
							}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
								className: SettingsView_module_css_default.scopeNote,
								children: t("settings.scopeNote")
							})]
						}),
						catalog === null && /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
							className: SettingsView_module_css_default.warning,
							"data-settings-catalog-unavailable": "",
							children: [
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
									className: SettingsView_module_css_default.warningText,
									children: t("settings.catalogUnavailable")
								}),
								catalogError !== void 0 && catalogError !== "" && /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("p", {
									className: SettingsView_module_css_default.warningDetail,
									children: [
										t("settings.catalogError"),
										": ",
										catalogError
									]
								}),
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
									className: SettingsView_module_css_default.errorActions,
									children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("button", {
										type: "button",
										className: SettingsView_module_css_default.secondaryButton,
										onClick: retry,
										"data-settings-retry": "",
										children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(IconRefresh, { size: 13 }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: t("settings.retry") })]
									})
								})
							]
						}),
						catalog !== null && catalogError !== void 0 && catalogError !== "" && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
							className: SettingsView_module_css_default.warning,
							"data-settings-catalog-error": "",
							children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("p", {
								className: SettingsView_module_css_default.warningText,
								children: [
									t("settings.catalogError"),
									": ",
									catalogError
								]
							})
						}),
						catalog !== null && catalog.failures.length > 0 && /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
							className: SettingsView_module_css_default.warning,
							"data-settings-catalog-failures": "",
							children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
								className: SettingsView_module_css_default.warningTitle,
								children: t("settings.catalogFailures")
							}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("ul", {
								className: SettingsView_module_css_default.failureList,
								children: catalog.failures.map((failure, index) => /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("li", { children: [failure.name !== "" ? `${failure.name}: ` : "", failure.message] }, `${failure.id}-${index}`))
							})]
						}),
						catalog !== null && invalid.length > 0 && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
							className: SettingsView_module_css_default.warning,
							role: "alert",
							"data-settings-stale": "",
							children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
								className: SettingsView_module_css_default.warningText,
								children: t("settings.stale", { routes: staleRoutes })
							})
						}),
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
							className: SettingsView_module_css_default.roleList,
							children: roleKeys.map((key) => {
								const title = roleTitle(key);
								const description = roleDescription(key);
								const value = draft[key] ?? "";
								const choice = describeChoice(value, catalog);
								const selectId = `${uid}-select-${key}`;
								const effortId = `${uid}-effort-${key}`;
								const descId = `${uid}-desc-${key}`;
								const effectiveId = `${uid}-effective-${key}`;
								const route = choice.route;
								const model = route === void 0 ? void 0 : catalogModelFor(catalog, route);
								const efforts = modelEfforts(catalog, route);
								const selectedEffort = draftEffort[key] ?? "";
								const effortValue = route === void 0 ? "" : selectedEffort;
								const staleEffort = route !== void 0 && selectedEffort !== "" && !efforts.some((effort) => effort.id === selectedEffort);
								const defaultEffortId = model?.reasoning?.defaultEffort;
								const defaultEffortName = defaultEffortId === void 0 ? void 0 : efforts.find((effort) => effort.id === defaultEffortId)?.name ?? defaultEffortId;
								const effortOptions = [];
								if (route === void 0) effortOptions.push({
									value: "",
									label: t("settings.effortInherit")
								});
								else {
									effortOptions.push({
										value: "",
										label: choice.unavailable || efforts.length === 0 ? t("settings.effortDefault") : defaultEffortName === void 0 ? t("settings.effortDefault") : t("settings.effortDefaultWith", { effort: defaultEffortName })
									});
									for (const effort of efforts) effortOptions.push({
										value: effort.id,
										label: effort.name
									});
									if (staleEffort) effortOptions.push({
										value: selectedEffort,
										label: `⚠ ${selectedEffort} — ${t("settings.unavailable")}`,
										disabled: true
									});
								}
								const effortDisabled = catalog === null || saving || route === void 0 || choice.unavailable || efforts.length === 0 && !staleEffort;
								const selectedEffortName = selectedEffort === "" ? void 0 : efforts.find((effort) => effort.id === selectedEffort)?.name ?? selectedEffort;
								const effectiveRoute = route === void 0 ? t("settings.effectiveInherit", { route: inheritedSelection }) : t("settings.effective", { route: modelRouteLabel(route) });
								const effective = selectedEffortName === void 0 ? effectiveRoute : `${effectiveRoute} · ${t("settings.effortEffective", { effort: selectedEffortName })}`;
								const flaggedRoute = choice.unavailable ? choice.route : void 0;
								return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
									className: SettingsView_module_css_default.roleCard,
									"data-role-row": key,
									children: [
										/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
											className: SettingsView_module_css_default.roleInfo,
											children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("label", {
												className: SettingsView_module_css_default.roleTitle,
												htmlFor: selectId,
												children: title
											}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
												className: SettingsView_module_css_default.roleDesc,
												id: descId,
												children: description
											})]
										}),
										/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
											className: SettingsView_module_css_default.roleControl,
											style: {
												display: "grid",
												gridTemplateColumns: "minmax(0, 1fr) minmax(124px, 150px)",
												alignItems: "center",
												gap: 10,
												minWidth: 0
											},
											children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("select", {
												id: selectId,
												className: SettingsView_module_css_default.select,
												value,
												onChange: (event) => {
													changeRole(key, event.currentTarget.value);
												},
												disabled: catalog === null || saving,
												"aria-describedby": `${descId} ${effectiveId}`,
												"data-role-select": key,
												children: [
													/* @__PURE__ */ (0, react_jsx_runtime.jsx)("option", {
														value: "",
														children: inheritOption
													}),
													selectGroups.map((group) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)("optgroup", {
														label: group.name,
														children: group.options.map((option) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)("option", {
															value: option.value,
															title: option.description,
															children: option.label
														}, option.value))
													}, group.id)),
													flaggedRoute !== void 0 && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("option", {
														value,
														disabled: true,
														children: formatUnavailableOption(flaggedRoute, t("settings.unavailable"))
													})
												]
											}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("select", {
												id: effortId,
												className: `${SettingsView_module_css_default.select} ${SettingsView_module_css_default.effortSelect}`,
												value: effortValue,
												onChange: (event) => {
													changeEffort(key, event.currentTarget.value);
												},
												disabled: effortDisabled,
												"aria-label": `${title} ${t("settings.effortLabel")}`,
												"aria-describedby": effectiveId,
												title: t("settings.effortLabel"),
												"data-role-effort": key,
												children: effortOptions.map((option) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)("option", {
													value: option.value,
													disabled: option.disabled,
													children: option.label
												}, option.value))
											})]
										}),
										/* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
											className: SettingsView_module_css_default.effective,
											id: effectiveId,
											"data-role-effective": key,
											children: effective
										})
									]
								}, key);
							})
						}),
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
							className: SettingsView_module_css_default.roleNote,
							children: t("settings.roleNote")
						}),
						/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
							className: SettingsView_module_css_default.footer,
							children: [
								/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
									className: SettingsView_module_css_default.actions,
									children: [
										/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
											type: "button",
											className: SettingsView_module_css_default.primaryButton,
											onClick: () => {
												save();
											},
											disabled: !canSave,
											"data-save-settings": "",
											children: saving ? t("settings.saving") : t("settings.save")
										}),
										/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
											type: "button",
											className: SettingsView_module_css_default.secondaryButton,
											onClick: inheritAll,
											disabled: !canInheritAll,
											"data-inherit-all": "",
											children: t("settings.inheritAll")
										}),
										/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
											type: "button",
											className: SettingsView_module_css_default.secondaryButton,
											onClick: resetDraft,
											disabled: !canReset,
											"data-reset-settings": "",
											children: t("settings.reset")
										}),
										/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
											className: SettingsView_module_css_default.status,
											"data-settings-status": saveState,
											role: "status",
											"aria-live": "polite",
											children: statusText
										})
									]
								}),
								saveState === "failed" && saveError !== null && /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("p", {
									className: SettingsView_module_css_default.saveError,
									role: "alert",
									"data-settings-error": "",
									children: [t("settings.saveFailed"), saveError !== "" ? `: ${saveError}` : ""]
								}),
								updatedAt !== void 0 && updatedAt > 0 && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
									className: SettingsView_module_css_default.updatedAt,
									"data-settings-updated-at": String(updatedAt),
									children: t("settings.updatedAt", { time: formatDateTime(updatedAt, locale) })
								})
							]
						})
					] })
				]
			});
		}
		// src/client/views/labels.ts
		/** Localized member status/role labels shared by the Members and Graph views. */
		const STATUS_KEYS = {
			starting: "status.starting",
			working: "status.working",
			waiting: "status.waiting",
			done: "status.done",
			failed: "status.failed",
			stopped: "status.stopped",
			removed: "status.removed"
		};
		/** Localized status label for one member status. */
		function memberStatusLabel(status, t) {
			return t(STATUS_KEYS[status]);
		}
		const ROLE_KEYS = {
			coordinator: "role.coordinator",
			worker: "role.worker"
		};
		/** Localized role label; custom roles are shown as stored. */
		function memberRoleLabel(member, t, isCoordinator) {
			if (isCoordinator) return t("role.coordinator");
			const key = ROLE_KEYS[member.role.toLocaleLowerCase()];
			return key === void 0 ? member.role : t(key);
		}
		/** Coordinator detection with a v1 fallback for rosters that omit the flag. */
		function isCoordinatorMember(member) {
			return member.isCoordinator === true || member.name === "lead";
		}
		// \0dsh-css:src/client/views/MembersView.module.css.mjs
		const css$3 = ".swarm-MembersView-module_root{flex-direction:column;gap:10px;min-width:0;display:flex;container:swarm/inline-size}.swarm-MembersView-module_srOnly{clip:rect(0 0 0 0);white-space:nowrap;border:0;width:1px;height:1px;margin:-1px;padding:0;position:absolute;overflow:hidden}.swarm-MembersView-module_search{border:1px solid var(--sw-border,#0000001a);background:var(--sw-field,#0000000a);height:34px;color:var(--sw-fg-muted,#5d676f);box-sizing:border-box;border-radius:8px;align-items:center;gap:6px;padding:0 9px;display:flex}.swarm-MembersView-module_search:focus-within{border-color:color-mix(in srgb, var(--sw-primary,#007acc) 60%, var(--sw-border,#0000001a));box-shadow:0 0 0 2px color-mix(in srgb, var(--sw-primary,#007acc) 16%, transparent)}.swarm-MembersView-module_searchIcon{color:var(--sw-fg-faint,#9da5ab);flex:none;align-items:center;display:inline-flex}.swarm-MembersView-module_searchInput{min-width:0;height:100%;color:var(--sw-fg,#1d1f21);font:inherit;background:0 0;border:none;outline:none;flex:1;padding:0;font-size:12.5px}.swarm-MembersView-module_searchInput::placeholder{color:var(--sw-fg-faint,#9da5ab)}.swarm-MembersView-module_group,.swarm-MembersView-module_coordinatorSection{border:1px solid var(--sw-card-border,#00000014);background:var(--sw-card,#fff);border-radius:10px;min-width:0;overflow:hidden}.swarm-MembersView-module_coordinatorSection{border-color:color-mix(in srgb, var(--sw-warning,#bca136) 30%, var(--sw-card-border,#00000014));background:color-mix(in srgb, var(--sw-warning,#bca136) 4%, var(--sw-card,#fff))}.swarm-MembersView-module_coordinatorHead{padding:9px 12px 0}.swarm-MembersView-module_groupHead{align-items:center;gap:6px;padding:9px 12px 2px;display:flex}.swarm-MembersView-module_groupTitle{color:var(--sw-fg-muted,#5d676f);letter-spacing:.04em;text-transform:uppercase;margin:0;font-size:11px;font-weight:600;line-height:16px}.swarm-MembersView-module_groupCount{background:var(--sw-fill,#0000000f);min-width:16px;height:16px;color:var(--sw-fg-muted,#5d676f);font-variant-numeric:tabular-nums;box-sizing:border-box;border-radius:999px;justify-content:center;align-items:center;padding:0 5px;font-size:10.5px;font-weight:550;line-height:1;display:inline-flex}.swarm-MembersView-module_list{margin:0;padding:0;list-style:none;display:block}.swarm-MembersView-module_memberRow{align-items:flex-start;gap:10px;padding:10px 12px;scroll-margin:12px;transition:background-color .18s,box-shadow .18s;display:flex}.swarm-MembersView-module_memberRow+.swarm-MembersView-module_memberRow{border-top:1px solid var(--sw-border,#0000001a)}.swarm-MembersView-module_memberRow:last-child{padding-bottom:12px}.swarm-MembersView-module_memberRowFocus{background:color-mix(in srgb, var(--sw-primary,#007acc) 7%, transparent);box-shadow:inset 2px 0 0 var(--sw-primary,#007acc)}.swarm-MembersView-module_memberBody{flex:1;min-width:0}.swarm-MembersView-module_memberTop{flex-wrap:wrap;align-items:center;gap:4px 6px;min-width:0;display:flex}.swarm-MembersView-module_memberName{min-width:0;color:var(--sw-fg,#1d1f21);overflow-wrap:anywhere;font-size:13.5px;font-weight:600;line-height:20px}.swarm-MembersView-module_roleChip{background:var(--sw-fill,#0000000f);max-width:100%;color:var(--sw-fg-muted,#5d676f);text-overflow:ellipsis;white-space:nowrap;border-radius:4px;align-items:center;padding:1px 6px;font-size:10.5px;font-weight:550;line-height:16px;display:inline-flex;overflow:hidden}.swarm-MembersView-module_youChip{background:color-mix(in srgb, var(--sw-primary,#007acc) 11%, transparent);max-width:100%;color:var(--sw-primary,#007acc);text-overflow:ellipsis;white-space:nowrap;border-radius:4px;align-items:center;padding:1px 6px;font-size:10.5px;font-weight:550;line-height:16px;display:inline-flex;overflow:hidden}.swarm-MembersView-module_unreadBadge{background:color-mix(in srgb, var(--sw-primary,#007acc) 13%, transparent);color:var(--sw-primary,#007acc);white-space:nowrap;font-variant-numeric:tabular-nums;border-radius:999px;align-items:center;margin-left:auto;padding:1px 7px;font-size:10.5px;font-weight:600;line-height:16px;display:inline-flex}.swarm-MembersView-module_statusLine{min-width:0;color:var(--sw-fg-2,#3d4348);flex-wrap:wrap;align-items:center;gap:3px 5px;margin-top:2px;font-size:11.5px;line-height:16px;display:flex}.swarm-MembersView-module_statusDot{background:var(--sw-fg-faint,#9da5ab);box-sizing:border-box;border-radius:50%;flex:none;width:7px;height:7px}.swarm-MembersView-module_statusDot[data-status=working],.swarm-MembersView-module_statusDot[data-status=done]{background:var(--sw-success,#63984f)}.swarm-MembersView-module_statusDot[data-status=done]{opacity:.78}.swarm-MembersView-module_statusDot[data-status=starting],.swarm-MembersView-module_statusDot[data-status=waiting]{border:1.5px solid var(--sw-warning,#bca136);background:0 0}.swarm-MembersView-module_statusDot[data-status=failed]{background:var(--sw-error,#cb3d3d)}.swarm-MembersView-module_statusDot[data-status=stopped],.swarm-MembersView-module_statusDot[data-status=removed]{background:var(--sw-fg-faint,#9da5ab)}.swarm-MembersView-module_statusText{color:var(--sw-fg-2,#3d4348);white-space:nowrap;font-weight:500}.swarm-MembersView-module_lastActive{color:var(--sw-fg-muted,#5d676f);font-variant-numeric:tabular-nums;white-space:nowrap;margin-left:auto;font-size:11px}.swarm-MembersView-module_task{color:var(--sw-fg-2,#3d4348);overflow-wrap:anywhere;-webkit-line-clamp:3;-webkit-box-orient:vertical;margin:5px 0 0;font-size:12px;line-height:1.5;display:-webkit-box;overflow:hidden}.swarm-MembersView-module_errorText{color:var(--sw-error,#cb3d3d);overflow-wrap:anywhere;margin:4px 0 0;font-size:11.5px;line-height:1.45}.swarm-MembersView-module_memberMeta{flex-wrap:wrap;align-items:center;gap:4px 6px;margin-top:5px;display:flex}.swarm-MembersView-module_modelChip{border:1px solid var(--sw-border,#0000001a);background:var(--sw-field,#0000000a);max-width:100%;color:var(--sw-fg-muted,#5d676f);font-family:var(--sw-mono,ui-monospace, monospace);text-overflow:ellipsis;white-space:nowrap;border-radius:4px;align-items:center;padding:1px 6px;font-size:10.5px;line-height:16px;display:inline-flex;overflow:hidden}.swarm-MembersView-module_actions{flex-wrap:wrap;gap:6px;margin-top:7px;display:flex}.swarm-MembersView-module_actionChip{border:1px solid var(--sw-border,#0000001a);background:var(--sw-field,#0000000a);height:26px;color:var(--sw-fg-2,#3d4348);font:inherit;white-space:nowrap;cursor:pointer;border-radius:6px;align-items:center;gap:4px;padding:0 8px;font-size:11px;font-weight:500;line-height:1;transition:border-color .15s,background-color .15s,color .15s;display:inline-flex}.swarm-MembersView-module_actionChip:hover:not(:disabled){border-color:color-mix(in srgb, var(--sw-primary,#007acc) 42%, var(--sw-border,#0000001a));background:color-mix(in srgb, var(--sw-primary,#007acc) 7%, transparent);color:var(--sw-fg,#1d1f21)}.swarm-MembersView-module_actionChip:disabled{opacity:.45;cursor:default}.swarm-MembersView-module_actionChip:focus-visible{outline:2px solid color-mix(in srgb, var(--sw-primary,#007acc) 70%, transparent);outline-offset:2px}.swarm-MembersView-module_noSession{color:var(--sw-fg-faint,#9da5ab);margin:6px 0 0;font-size:11px;line-height:16px}.swarm-MembersView-module_otherToggle{width:100%;color:var(--sw-fg-muted,#5d676f);font:inherit;letter-spacing:.03em;text-align:left;cursor:pointer;background:0 0;border:none;align-items:center;gap:6px;padding:9px 12px;font-size:11px;font-weight:600;line-height:16px;display:flex}.swarm-MembersView-module_otherToggle:hover{background:var(--sw-fill,#0000000f);color:var(--sw-fg,#1d1f21)}.swarm-MembersView-module_otherToggle:focus-visible{outline:2px solid color-mix(in srgb, var(--sw-primary,#007acc) 70%, transparent);outline-offset:-2px}.swarm-MembersView-module_otherToggle>svg{color:var(--sw-fg-faint,#9da5ab);flex:none}.swarm-MembersView-module_group>div[hidden]{display:none}.swarm-MembersView-module_emptyCard{border:1px dashed var(--sw-border,#0000001a);background:var(--sw-card,#fff);text-align:center;border-radius:10px;flex-direction:column;align-items:center;gap:4px;padding:22px 16px;display:flex}.swarm-MembersView-module_emptyTitle{color:var(--sw-fg,#1d1f21);margin:0;font-size:13px;font-weight:600;line-height:20px}.swarm-MembersView-module_emptyBody{max-width:280px;color:var(--sw-fg-muted,#5d676f);overflow-wrap:anywhere;margin:0;font-size:12px;line-height:1.55}@container swarm (width<=430px){.swarm-MembersView-module_memberRow{gap:9px;padding:9px 10px}.swarm-MembersView-module_memberRow:last-child{padding-bottom:11px}.swarm-MembersView-module_coordinatorHead{padding:8px 10px 0}.swarm-MembersView-module_groupHead{padding:8px 10px 2px}.swarm-MembersView-module_otherToggle{padding:8px 10px}.swarm-MembersView-module_unreadBadge{margin-left:0}}@media (prefers-reduced-motion:reduce){.swarm-MembersView-module_memberRow,.swarm-MembersView-module_actionChip{transition:none}}.swarm-MembersView-module_controls{flex-wrap:wrap;gap:6px;display:flex}.swarm-MembersView-module_controls button{font:inherit;color:var(--sw-fg);background:var(--sw-card);border:1px solid var(--sw-card-border);cursor:pointer;border-radius:6px;padding:3px 8px;font-size:11px}.swarm-MembersView-module_controls button:disabled{opacity:.55}";
		const tagId$3 = "dsh-agyswarmplus/MembersView.module.css";
		if (typeof document !== "undefined") {
			const selector = "style[data-plugin-css=" + JSON.stringify(tagId$3) + "]";
			let tag = document.querySelector(selector);
			if (tag === null) {
				tag = document.createElement("style");
				tag.dataset.plugin = "dsh-agyswarmplus";
				tag.dataset.pluginCss = tagId$3;
				document.head.appendChild(tag);
			}
			if (tag.textContent !== css$3) tag.textContent = css$3;
		}
		var MembersView_module_css_default = {
			"actionChip": "swarm-MembersView-module_actionChip",
			"actions": "swarm-MembersView-module_actions",
			"controls": "swarm-MembersView-module_controls",
			"coordinatorHead": "swarm-MembersView-module_coordinatorHead",
			"coordinatorSection": "swarm-MembersView-module_coordinatorSection",
			"emptyBody": "swarm-MembersView-module_emptyBody",
			"emptyCard": "swarm-MembersView-module_emptyCard",
			"emptyTitle": "swarm-MembersView-module_emptyTitle",
			"errorText": "swarm-MembersView-module_errorText",
			"group": "swarm-MembersView-module_group",
			"groupCount": "swarm-MembersView-module_groupCount",
			"groupHead": "swarm-MembersView-module_groupHead",
			"groupTitle": "swarm-MembersView-module_groupTitle",
			"lastActive": "swarm-MembersView-module_lastActive",
			"list": "swarm-MembersView-module_list",
			"memberBody": "swarm-MembersView-module_memberBody",
			"memberMeta": "swarm-MembersView-module_memberMeta",
			"memberName": "swarm-MembersView-module_memberName",
			"memberRow": "swarm-MembersView-module_memberRow",
			"memberRowFocus": "swarm-MembersView-module_memberRowFocus",
			"memberTop": "swarm-MembersView-module_memberTop",
			"modelChip": "swarm-MembersView-module_modelChip",
			"noSession": "swarm-MembersView-module_noSession",
			"otherToggle": "swarm-MembersView-module_otherToggle",
			"roleChip": "swarm-MembersView-module_roleChip",
			"root": "swarm-MembersView-module_root",
			"search": "swarm-MembersView-module_search",
			"searchIcon": "swarm-MembersView-module_searchIcon",
			"searchInput": "swarm-MembersView-module_searchInput",
			"srOnly": "swarm-MembersView-module_srOnly",
			"statusDot": "swarm-MembersView-module_statusDot",
			"statusLine": "swarm-MembersView-module_statusLine",
			"statusText": "swarm-MembersView-module_statusText",
			"task": "swarm-MembersView-module_task",
			"unreadBadge": "swarm-MembersView-module_unreadBadge",
			"youChip": "swarm-MembersView-module_youChip"
		};
		// src/client/views/MembersView.tsx
		/**
		* Members view: the coordinator pinned first, workers grouped by lifecycle
		* (Working, Standing by, Done, and a collapsed Stopped / failed disclosure),
		* searchable by name/role/task/model, with explicit child-session actions.
		*/
		const GROUP_STATUSES = {
			working: ["working", "starting"],
			waiting: ["waiting"],
			done: ["done"],
			other: [
				"failed",
				"stopped",
				"removed"
			]
		};
		const GROUP_TITLE_KEYS = {
			working: "members.working",
			waiting: "members.waiting",
			done: "members.done"
		};
		/** One member row: bee tile, identity, status, task/model, unread, actions. */
		function MemberRow({ member, control, isCoordinator, isYou, isFocused, t, locale, now, onOpenMember, onOpenMemberAside }) {
			const role = memberRoleLabel(member, t, isCoordinator);
			const zh = locale.startsWith("zh");
			const [busy, setBusy] = (0, react.useState)(false);
			const [failure, setFailure] = (0, react.useState)("");
			const status = member.paused ? zh ? "已暂停" : "Paused" : memberStatusLabel(member.status, t);
			const act = async (action) => {
				if (!control || busy) return;
				if (action === "stop" && !window.confirm((zh ? "停止执行成员 " : "Stop worker ") + member.name + "?")) return;
				const instructions = [
					"continue",
					"redirect",
					"handoff"
				].includes(action) ? window.prompt(member.name === "swarm-leader" ? t("members.reworkPrompt") : zh ? "填写本次任务要求和写入范围" : "Enter task instructions and write scope")?.trim() : void 0;
				if ([
					"continue",
					"redirect",
					"handoff"
				].includes(action) && !instructions) return;
				if (action === "handoff" && !window.confirm(zh ? "将引用原会话，中断当前成员并启动同模型新会话接手。继续吗？" : "Reference and interrupt this worker, then launch a replacement on the same model?")) return;
				setBusy(true);
				setFailure("");
				try {
					await control(member.name, action, instructions);
				} catch (error) {
					setFailure(error instanceof Error ? error.message : String(error));
				} finally {
					setBusy(false);
				}
			};
			const model = shortModel(member.model);
			const relative = formatRelative(member.lastActiveAt, now, locale);
			const lastActiveTitle = formatDateTime(member.lastActiveAt, locale, now);
			const hasSession = member.sessionId !== void 0 && member.sessionId !== "";
			const rowClass = [
				MembersView_module_css_default.memberRow,
				isCoordinator ? MembersView_module_css_default.memberRowCoordinator : "",
				isFocused ? MembersView_module_css_default.memberRowFocus : ""
			].filter(Boolean).join(" ");
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("li", {
				className: rowClass,
				"data-member-row": member.name,
				"data-member-name": member.name,
				"data-member-status": member.status,
				"data-coordinator": isCoordinator ? "true" : void 0,
				"data-focus": isFocused ? "true" : void 0,
				children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(BeeTile, {
					name: member.name,
					mood: moodOf(member.status, isCoordinator),
					size: "md",
					showStatus: true,
					status: member.status,
					title: member.name
				}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
					className: MembersView_module_css_default.memberBody,
					children: [
						/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
							className: MembersView_module_css_default.memberTop,
							children: [
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
									className: MembersView_module_css_default.memberName,
									children: member.name
								}),
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
									className: MembersView_module_css_default.roleChip,
									children: role
								}),
								isYou && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
									className: MembersView_module_css_default.youChip,
									children: t("members.you")
								}),
								member.unread > 0 && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
									className: MembersView_module_css_default.unreadBadge,
									"data-unread-badge": "",
									children: t("members.unread", { n: member.unread })
								})
							]
						}),
						/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
							className: MembersView_module_css_default.statusLine,
							children: [
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
									className: MembersView_module_css_default.statusDot,
									"data-status": member.status,
									"aria-hidden": "true"
								}),
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
									className: MembersView_module_css_default.statusText,
									children: status
								}),
								/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
									className: MembersView_module_css_default.lastActive,
									title: `${t("common.lastActive")}: ${lastActiveTitle}`,
									children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
										className: MembersView_module_css_default.srOnly,
										children: [t("common.lastActive"), " "]
									}), relative]
								})
							]
						}),
						member.usage && /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
							className: MembersView_module_css_default.task,
							children: [
								zh ? "输入 / 缓存 / 输出" : "Input / cache / output",
								" · ",
								[
									member.usage.input,
									member.usage.cached,
									member.usage.output
								].map((n) => n.toLocaleString()).join(" / "),
								" · ",
								member.usage.steps,
								zh ? " 步" : " steps",
								" · ",
								member.usage.wakes,
								zh ? " 次通知" : " notices",
								member.usage.credits !== void 0 && " · " + member.usage.credits.toFixed(2) + " credits"
							]
						}),
						control && !isCoordinator && hasSession && /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
							className: MembersView_module_css_default.controls,
							children: [(member.name === "swarm-leader" ? [["continue", t("members.reopenReview")]] : member.status === "done" ? [["continue", zh ? "继续任务" : "Continue"]] : ["working", "waiting"].includes(member.status) ? [
								member.paused ? ["resume", zh ? "恢复" : "Resume"] : ["pause", zh ? "暂停" : "Pause"],
								["redirect", zh ? "调整要求" : "Redirect"],
								...member.paused ? [] : [["handoff", zh ? "交接" : "Hand off"]],
								["stop", zh ? "停止" : "Stop"]
							] : []).map(([action, label]) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
								disabled: busy,
								type: "button",
								onClick: () => void act(action),
								children: label
							}, action)), failure && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
								role: "alert",
								className: MembersView_module_css_default.errorText,
								children: failure
							})]
						}),
						member.task.trim() !== "" && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
							className: MembersView_module_css_default.task,
							title: member.task,
							children: member.task
						}),
						member.error !== void 0 && member.error.trim() !== "" && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
							className: MembersView_module_css_default.errorText,
							children: member.error
						}),
						model !== void 0 && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
							className: MembersView_module_css_default.memberMeta,
							children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
								className: MembersView_module_css_default.modelChip,
								title: `${t("members.model")}: ${member.model ?? model}`,
								children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
									className: MembersView_module_css_default.srOnly,
									children: [t("members.model"), " "]
								}), model]
							})
						}),
						!isCoordinator && (hasSession ? /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
							className: MembersView_module_css_default.actions,
							children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("button", {
								type: "button",
								className: MembersView_module_css_default.actionChip,
								onClick: () => {
									onOpenMember?.(member);
								},
								disabled: onOpenMember === void 0,
								title: t("members.openConversation"),
								"aria-label": t("action.openMemberAria", { name: member.name }),
								"data-action": "open-member",
								children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(IconExternal, { size: 13 }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: t("members.openConversation") })]
							}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("button", {
								type: "button",
								className: MembersView_module_css_default.actionChip,
								onClick: () => {
									onOpenMemberAside?.(member);
								},
								disabled: onOpenMemberAside === void 0,
								title: t("members.openAside"),
								"aria-label": t("action.openAsideAria", { name: member.name }),
								"data-action": "open-aside",
								children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(IconSidebar, { size: 13 }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: t("members.openAside") })]
							})]
						}) : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
							className: MembersView_module_css_default.noSession,
							"data-no-session": "",
							children: t("members.noSession")
						}))
					]
				})]
			});
		}
		/** Members and their lifecycle groups. */
		function MembersView({ members, control, viewer, t, locale, now, focusMember, onOpenMember, onOpenMemberAside }) {
			const [query, setQuery] = (0, react.useState)("");
			const [showOther, setShowOther] = (0, react.useState)(false);
			const rootRef = (0, react.useRef)(null);
			const preparedFocusRef = (0, react.useRef)(void 0);
			const autoExpandedFocusRef = (0, react.useRef)(void 0);
			const scrolledFocusRef = (0, react.useRef)(void 0);
			const uid = (0, react.useId)().replace(/[^a-zA-Z0-9_-]/g, "");
			const coordinator = (0, react.useMemo)(() => members.find((member) => isCoordinatorMember(member)), [members]);
			const workers = (0, react.useMemo)(() => members.filter((member) => member !== coordinator), [members, coordinator]);
			const hasWorkers = workers.length > 0;
			const searchActive = hasWorkers && query.trim() !== "";
			const needle = query.trim().toLocaleLowerCase();
			const matches = (member, isCoordinator) => {
				if (!searchActive) return true;
				const role = memberRoleLabel(member, t, isCoordinator);
				return [
					member.name,
					member.role,
					role,
					member.task,
					member.model ?? ""
				].join("\n").toLocaleLowerCase().includes(needle);
			};
			const coordinatorVisible = coordinator !== void 0 && matches(coordinator, true);
			const filteredWorkers = workers.filter((member) => matches(member, false));
			const groupMembers = {
				working: filteredWorkers.filter((member) => GROUP_STATUSES.working.includes(member.status)),
				waiting: filteredWorkers.filter((member) => GROUP_STATUSES.waiting.includes(member.status)),
				done: filteredWorkers.filter((member) => GROUP_STATUSES.done.includes(member.status)),
				other: filteredWorkers.filter((member) => GROUP_STATUSES.other.includes(member.status))
			};
			const anyWorkerMatch = filteredWorkers.length > 0;
			const anyMatch = coordinatorVisible || anyWorkerMatch;
			const isYou = (member, isCoordinator) => viewer.memberId === member.id || isCoordinator && viewer.kind === "root";
			(0, react.useEffect)(() => {
				if (focusMember === void 0) {
					preparedFocusRef.current = void 0;
					autoExpandedFocusRef.current = void 0;
					scrolledFocusRef.current = void 0;
					return;
				}
				if (preparedFocusRef.current !== focusMember) {
					preparedFocusRef.current = focusMember;
					setQuery("");
				}
				if (autoExpandedFocusRef.current === focusMember) return;
				const target = members.find((member) => member.name === focusMember);
				if (target === void 0) return;
				autoExpandedFocusRef.current = focusMember;
				if (target !== coordinator && GROUP_STATUSES.other.includes(target.status)) setShowOther(true);
			}, [
				focusMember,
				members,
				coordinator
			]);
			(0, react.useEffect)(() => {
				if (focusMember === void 0) return;
				if (scrolledFocusRef.current === focusMember) return;
				const root = rootRef.current;
				if (root === null) return;
				const row = Array.from(root.querySelectorAll("[data-member-row]")).find((element) => element.getAttribute("data-member-row") === focusMember);
				if (row === void 0) return;
				if (typeof row.scrollIntoView === "function") row.scrollIntoView({ block: "nearest" });
				scrolledFocusRef.current = focusMember;
			}, [
				focusMember,
				members,
				query,
				showOther
			]);
			const supervisor = members.find((m) => m.name === "swarm-leader" && m.role === "swarm-leader");
			const canManage = (member) => {
				if (viewer.kind !== "root" || member.isCoordinator) return false;
				if (member === supervisor) return member.status === "done" || member.status === "failed";
				return !supervisor || ["working", "waiting"].includes(supervisor.status);
			};
			const renderRow = (member, isCoordinator) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)(MemberRow, {
				member,
				control: canManage(member) ? control : void 0,
				isCoordinator,
				isYou: isYou(member, isCoordinator),
				isFocused: focusMember === member.name,
				t,
				locale,
				now,
				onOpenMember,
				onOpenMemberAside
			}, member.id);
			const showResults = !searchActive || anyMatch;
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				className: MembersView_module_css_default.root,
				ref: rootRef,
				"data-members-view": "",
				children: [hasWorkers && /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
					className: MembersView_module_css_default.search,
					children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
						className: MembersView_module_css_default.searchIcon,
						"aria-hidden": "true",
						children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(IconSearch, { size: 14 })
					}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("input", {
						type: "search",
						className: MembersView_module_css_default.searchInput,
						value: query,
						onChange: (event) => {
							setQuery(event.currentTarget.value);
						},
						placeholder: t("members.search"),
						"aria-label": t("members.searchAria"),
						autoComplete: "off",
						spellCheck: false,
						"data-members-search": ""
					})]
				}), showResults ? /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [
					coordinator !== void 0 && coordinatorVisible && /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("section", {
						className: MembersView_module_css_default.coordinatorSection,
						"aria-labelledby": `${uid}-coordinator`,
						"data-member-group": "coordinator",
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
							className: MembersView_module_css_default.coordinatorHead,
							children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("h2", {
								className: MembersView_module_css_default.groupTitle,
								id: `${uid}-coordinator`,
								children: t("members.coordinator")
							})
						}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("ul", {
							className: MembersView_module_css_default.list,
							children: renderRow(coordinator, true)
						})]
					}),
					[
						"working",
						"waiting",
						"done"
					].map((groupId) => {
						const list = groupMembers[groupId];
						if (list.length === 0) return null;
						const headingId = `${uid}-${groupId}`;
						return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("section", {
							className: MembersView_module_css_default.group,
							"data-member-group": groupId,
							"aria-labelledby": headingId,
							children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
								className: MembersView_module_css_default.groupHead,
								children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("h2", {
									className: MembersView_module_css_default.groupTitle,
									id: headingId,
									children: t(GROUP_TITLE_KEYS[groupId])
								}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
									className: MembersView_module_css_default.groupCount,
									children: list.length
								})]
							}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("ul", {
								className: MembersView_module_css_default.list,
								children: list.map((member) => renderRow(member, false))
							})]
						}, groupId);
					}),
					groupMembers.other.length > 0 && /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("section", {
						className: MembersView_module_css_default.group,
						"data-member-group": "other",
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("button", {
							type: "button",
							className: MembersView_module_css_default.otherToggle,
							"aria-expanded": showOther,
							"aria-controls": `${uid}-other`,
							onClick: () => {
								setShowOther((value) => !value);
							},
							"data-other-toggle": "",
							children: [showOther ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(IconChevronDown, { size: 14 }) : /* @__PURE__ */ (0, react_jsx_runtime.jsx)(IconChevronRight, { size: 14 }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: t("members.removedToggle", { n: groupMembers.other.length }) })]
						}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
							id: `${uid}-other`,
							hidden: !showOther,
							children: showOther && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("ul", {
								className: MembersView_module_css_default.list,
								children: groupMembers.other.map((member) => renderRow(member, false))
							})
						})]
					}),
					!hasWorkers && /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: MembersView_module_css_default.emptyCard,
						"data-members-empty": "roster",
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("h2", {
							className: MembersView_module_css_default.emptyTitle,
							children: t("members.noMembers")
						}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
							className: MembersView_module_css_default.emptyBody,
							children: t("members.noMembersBody")
						})]
					})
				] }) : /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
					className: MembersView_module_css_default.emptyCard,
					"data-members-empty": "search",
					children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("h2", {
						className: MembersView_module_css_default.emptyTitle,
						children: t("members.empty")
					}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
						className: MembersView_module_css_default.emptyBody,
						children: t("members.emptyBody")
					})]
				})]
			});
		}
		// src/shared/mentions.ts
		/**
		* Targets for one stored message. `expandAll` adds every other member for
		* `@all`; direct targets are always included. Self and unknown names are ignored.
		*/
		function messageTargets(message, members, expandAll) {
			const roster = new Set(members.map((member) => member.name));
			const self = message.agent;
			const direct = message.to.filter((name) => name !== self && roster.has(name));
			const viaAll = [];
			if (message.broadcast && expandAll) {
				for (const member of members) if (member.name !== self && !direct.includes(member.name)) viaAll.push(member.name);
			}
			return {
				direct,
				viaAll
			};
		}
		// src/shared/graph.ts
		function isGraphMessage(message) {
			return message.kind !== "system";
		}
		/** Highest seq among graph-eligible messages. */
		function graphHead(messages) {
			let head = 0;
			for (const message of messages) if (isGraphMessage(message) && message.seq > head) head = message.seq;
			return head;
		}
		/**
		* Build the graph for the prefix ending at `uptoSeq`.
		*
		* Nodes are all roster members by default; with `hideInactive`, nodes that did
		* not participate up to the prefix are removed (the coordinator always stays).
		* Replay highlights only messages in the prefix, and new messages after the
		* prefix do not affect nodes, counts, or edges.
		*/
		function buildGraphState(messages, members, options = {}) {
			const expandAll = options.expandAll === true;
			const hideInactive = options.hideInactive === true;
			const highlightCurrent = options.highlightCurrent === true;
			const eligible = messages.filter(isGraphMessage).filter((message) => message.seq <= (options.uptoSeq ?? Number.POSITIVE_INFINITY)).slice().sort((left, right) => left.seq - right.seq);
			const uptoSeq = options.uptoSeq ?? (eligible.length === 0 ? 0 : eligible[eligible.length - 1].seq);
			const rosterNames = new Set(members.map((member) => member.name));
			const active = /* @__PURE__ */ new Set();
			const coordinator = members.find((member) => member.isCoordinator)?.name ?? "lead";
			active.add(coordinator);
			const edgeMap = /* @__PURE__ */ new Map();
			const broadcasts = {};
			const unaddressed = {};
			const bump = (from, to, field) => {
				const key = `${from}>${to}`;
				const entry = edgeMap.get(key) ?? {
					direct: 0,
					broadcast: 0
				};
				entry[field] += 1;
				edgeMap.set(key, entry);
			};
			let last = null;
			for (const message of eligible) {
				if (!rosterNames.has(message.agent)) continue;
				last = message;
				active.add(message.agent);
				const { direct, viaAll } = messageTargets(message, members, expandAll);
				for (const target of direct) {
					active.add(target);
					bump(message.agent, target, "direct");
				}
				for (const target of viaAll) {
					active.add(target);
					bump(message.agent, target, "broadcast");
				}
				if (message.broadcast) broadcasts[message.agent] = (broadcasts[message.agent] ?? 0) + 1;
				else if (direct.length === 0) unaddressed[message.agent] = (unaddressed[message.agent] ?? 0) + 1;
			}
			const currentMessage = highlightCurrent ? last : null;
			const currentTargets = currentMessage === null ? {
				direct: [],
				viaAll: []
			} : messageTargets(currentMessage, members, expandAll);
			const currentTargetSet = /* @__PURE__ */ new Set([...currentTargets.direct, ...currentTargets.viaAll]);
			const current = currentMessage === null ? null : {
				seq: currentMessage.seq,
				from: currentMessage.agent,
				targets: [...currentTargetSet],
				direct: currentTargets.direct,
				broadcast: currentMessage.broadcast
			};
			const visibleMembers = hideInactive ? members.filter((member) => member.isCoordinator === true || active.has(member.name)) : members;
			const visible = new Set(visibleMembers.map((member) => member.name));
			const nodes = visibleMembers.map((member) => ({
				id: member.name,
				name: member.name,
				role: member.role,
				status: member.status,
				isCoordinator: member.isCoordinator === true,
				active: active.has(member.name),
				current: currentMessage?.agent === member.name
			}));
			const edges = [];
			let maxWeight = 0;
			for (const [key, counts] of [...edgeMap.entries()].sort(([a], [b]) => a.localeCompare(b))) {
				const separator = key.indexOf(">");
				const from = key.slice(0, separator);
				const to = key.slice(separator + 1);
				if (!visible.has(from) || !visible.has(to)) continue;
				const total = counts.direct + counts.broadcast;
				if (total > maxWeight) maxWeight = total;
				edges.push({
					from,
					to,
					direct: counts.direct,
					broadcast: counts.broadcast,
					total,
					current: current !== null && current.from === from && currentTargetSet.has(to),
					currentTarget: current !== null && currentTargetSet.has(to)
				});
			}
			return {
				nodes,
				edges,
				active,
				broadcasts,
				unaddressed,
				current,
				uptoSeq,
				messageCount: eligible.length,
				maxWeight,
				hiddenInactive: hideInactive && visibleMembers.length !== members.length
			};
		}
		/** Compute the replay step list: every message seq that can be stepped to. */
		function replaySeqs(messages) {
			return messages.filter(isGraphMessage).map((message) => message.seq).sort((left, right) => left - right);
		}
		// src/client/views/graph-data.ts
		/**
		* Pure graph-window and replay-timing helpers for the Graph view.
		*
		* The view can replay either the loaded message window or the complete graph
		* fetched from the Host. This module merges late-arriving snapshot messages
		* onto a loaded full graph, detects sequence gaps that require a refetch, and
		* resolves the replay scope. Replay timing (first step, even pacing, real-time
		* pacing) is also pure and unit-tested.
		*/
		const REPLAY_EVEN_DELAY_MS = 1400;
		const REPLAY_MAX_DELAY_MS = 4e3;
		const REPLAY_SPEEDS = [
			.5,
			1,
			1.5,
			2,
			4,
			8
		];
		function toGraphMessage(message) {
			return { ...message };
		}
		function bySeq(left, right) {
			return left.seq - right.seq;
		}
		/**
		* Merge the current snapshot window onto a loaded full graph.
		*
		* With no full graph, the window is used as-is. With a full graph, messages
		* at or below the base's covered sequence come from the graph response, and
		* newer window messages are appended by seq. A gap is flagged when the first
		* appended sequence is more than one past the base coverage.
		*/
		function mergeGraphWindow(fullGraph, windowMessages) {
			const live = windowMessages.map(toGraphMessage).sort(bySeq);
			const liveLastSeq = live.length > 0 ? live[live.length - 1].seq : 0;
			if (fullGraph === null) {
				const graphMessages = live.filter((message) => message.kind !== "system");
				return {
					messages: live,
					graphMessages,
					steps: replaySeqs(graphMessages),
					baseLastSeq: 0,
					firstNewSeq: null,
					gap: false,
					lastGraphSeq: graphHead(graphMessages),
					coverageTo: liveLastSeq
				};
			}
			const base = fullGraph.messages.map(toGraphMessage).sort(bySeq);
			const baseLastSeq = Math.max(fullGraph.toSeq > 0 ? fullGraph.toSeq : 0, base.length > 0 ? base[base.length - 1].seq : 0);
			const merged = /* @__PURE__ */ new Map();
			for (const message of base) merged.set(message.seq, message);
			let firstNewSeq = null;
			let lastNewSeq = 0;
			for (const message of live) {
				if (message.seq <= baseLastSeq) continue;
				if (firstNewSeq === null) firstNewSeq = message.seq;
				if (message.seq > lastNewSeq) lastNewSeq = message.seq;
				if (!merged.has(message.seq)) merged.set(message.seq, message);
			}
			const messages = [...merged.values()].sort(bySeq);
			const graphMessages = messages.filter((message) => message.kind !== "system");
			return {
				messages,
				graphMessages,
				steps: replaySeqs(graphMessages),
				baseLastSeq,
				firstNewSeq,
				gap: firstNewSeq !== null && firstNewSeq > baseLastSeq + 1,
				lastGraphSeq: graphHead(graphMessages),
				coverageTo: Math.max(baseLastSeq, lastNewSeq)
			};
		}
		/**
		* Resolve the replay scope label/boundaries. With a full graph loaded the
		* scope is complete only when the response is marked complete and no live gap
		* was detected; otherwise only the loaded window is covered.
		*/
		function resolveGraphScope(input) {
			const { fullGraph, window: graphWindow, windowStart, head } = input;
			const lastLoadedSeq = graphWindow.messages.length > 0 ? graphWindow.messages[graphWindow.messages.length - 1].seq : 0;
			const coverageTo = Math.max(head, graphWindow.coverageTo, lastLoadedSeq, graphWindow.lastGraphSeq);
			if (fullGraph !== null) {
				const from = fullGraph.fromSeq > 0 ? fullGraph.fromSeq : 1;
				return {
					complete: fullGraph.complete !== false && graphWindow.gap === false,
					from,
					to: Math.max(from, coverageTo > 0 ? coverageTo : from)
				};
			}
			const complete = windowStart <= 1;
			const from = windowStart > 0 ? windowStart : 1;
			return {
				complete,
				from,
				to: Math.max(from, coverageTo > 0 ? coverageTo : from)
			};
		}
		function clampNumber(value, min, max) {
			return Math.min(max, Math.max(min, value));
		}
		/**
		* Delay before entering the 1-based step `nextStepIndex` (>= 2) while playing.
		*
		* Even pacing waits 1400 ms / speed per step. Real pacing uses the gap between
		* the step being entered and the previous message, scaled 1 minute = 1 second
		* at 1x and clamped to 250..4000 ms. The very first step after pressing play
		* uses REPLAY_FIRST_DELAY_MS (300 ms) instead.
		*/
		function delayForReplayStep(messages, nextStepIndex, pacing, speed) {
			const safeSpeed = Number.isFinite(speed) && speed > 0 ? speed : 1;
			if (pacing === "even") return REPLAY_EVEN_DELAY_MS / safeSpeed;
			const next = messages[nextStepIndex - 1];
			const previous = messages[nextStepIndex - 2];
			return clampNumber((next !== void 0 && previous !== void 0 ? Math.max(0, next.time - previous.time) : 0) / 60 / safeSpeed, 250, REPLAY_MAX_DELAY_MS);
		}
		const GRAPH_EDGE_MAX_TRIM_RATIO = .45;
		/**
		* Normalize a measured container width: finite, floored to an integer (so the
		* canvas never exceeds its measured stage by a fraction of a pixel), and at
		* least 320 px. Invalid/zero measurements fall back to the 368 px default.
		*/
		function normalizeGraphWidth(width) {
			if (!Number.isFinite(width) || width <= 0) return 368;
			return Math.max(320, Math.floor(width));
		}
		/** Full, unshortened pill width for one name. */
		function pillWidth(name) {
			return Math.max(72, 54 + Math.ceil(name.length * 6.8));
		}
		/**
		* Pill width for one node. The coordinator is never shortened; every other
		* name is capped at the layout's `maxW`.
		*/
		function nodePillWidth(node, maxW) {
			const full = pillWidth(node.name);
			if (node.isCoordinator) return full;
			return Math.min(maxW, full);
		}
		/** Roster order with the coordinator pinned first (the layout's row 0). */
		function orderNodes(nodes) {
			const coordinator = nodes.find((node) => node.isCoordinator);
			if (coordinator === void 0) return nodes.slice();
			return [coordinator, ...nodes.filter((node) => node !== coordinator)];
		}
		/** Lay out graph nodes for one measured width. */
		function layoutGraphNodes(nodes, rawWidth) {
			const width = normalizeGraphWidth(rawWidth);
			const ordered = orderNodes(nodes);
			const count = ordered.length;
			if (count === 0) return {
				width,
				height: 0,
				positions: []
			};
			const positions = [];
			if (count <= 16) {
				const w = Math.min(162, Math.max(116, width / Math.max(4, Math.ceil(count / 2) + 1) - 10));
				const rx = Math.max(60, width / 2 - w / 2 - 14);
				const ry = count <= 2 ? 60 : Math.min(220, Math.max(110, count * 20));
				const cx = width / 2;
				const cy = ry + 14 + 20;
				for (let index = 0; index < count; index += 1) {
					const node = ordered[index];
					const angle = -Math.PI / 2 + 2 * Math.PI * index / count;
					positions.push({
						...node,
						x: cx + rx * Math.cos(angle),
						y: cy + ry * Math.sin(angle),
						width: nodePillWidth(node, w),
						height: 28
					});
				}
				return {
					width,
					height: 2 * ry + 68,
					positions
				};
			}
			const minNodeW = 114;
			const lineH = 64;
			const rowGap = 40;
			const perLine = Math.max(1, Math.floor(width / 126));
			const coordinator = ordered[0];
			positions.push({
				...coordinator,
				x: width / 2,
				y: 32,
				width: nodePillWidth(coordinator, pillWidth(coordinator.name)),
				height: 28
			});
			const workers = ordered.slice(1);
			let cursor = 32;
			for (let offset = 0; offset < workers.length; offset += perLine) {
				const line = workers.slice(offset, offset + perLine);
				cursor += lineH;
				const gap = width / (line.length + 1);
				const rowW = Math.min(158, Math.max(minNodeW, gap - 12));
				const staggered = line.length > 3;
				line.forEach((node, column) => {
					const y = cursor + (staggered && column % 2 === 1 ? 14 : 0);
					positions.push({
						...node,
						x: gap * (column + 1),
						y,
						width: nodePillWidth(node, rowW),
						height: 28
					});
				});
				if (staggered) cursor += 14;
				cursor += rowGap;
			}
			return {
				width,
				height: cursor - rowGap + 14,
				positions
			};
		}
		function round2(value) {
			return Math.round(value * 100) / 100;
		}
		/** Distance from a pill center to its rectangle border along a unit ray. */
		function exitDistance(endpoint, ux, uy) {
			const tx = Math.abs(ux) > 1e-6 ? endpoint.width / 2 / Math.abs(ux) : Number.POSITIVE_INFINITY;
			const ty = Math.abs(uy) > 1e-6 ? endpoint.height / 2 / Math.abs(uy) : Number.POSITIVE_INFINITY;
			return Math.min(tx, ty);
		}
		/**
		* Curved arrow geometry from one pill center to another. Both ends are trimmed
		* to the pill border + 4 px (never more than 45% of the center distance), and
		* the curve bows 24 px perpendicular to the straight line. Reciprocal edges
		* therefore bow to opposite sides. Returns null for coincident centers.
		*/
		function buildEdgeGeometry(from, to, bend = 24) {
			const dx = to.x - from.x;
			const dy = to.y - from.y;
			const length = Math.hypot(dx, dy);
			if (!Number.isFinite(length) || length < 1e-6) return null;
			const ux = dx / length;
			const uy = dy / length;
			const maxTrim = length * GRAPH_EDGE_MAX_TRIM_RATIO;
			const startTrim = Math.min(maxTrim, exitDistance(from, ux, uy) + 4);
			const endTrim = Math.min(maxTrim, exitDistance(to, ux, uy) + 4);
			const startX = from.x + ux * startTrim;
			const startY = from.y + uy * startTrim;
			const endX = to.x - ux * endTrim;
			const endY = to.y - uy * endTrim;
			const nx = -uy;
			const ny = ux;
			const controlX = (startX + endX) / 2 + nx * bend;
			const controlY = (startY + endY) / 2 + ny * bend;
			const labelX = .25 * startX + .5 * controlX + .25 * endX;
			const labelY = .25 * startY + .5 * controlY + .25 * endY;
			return {
				d: `M ${round2(startX)} ${round2(startY)} Q ${round2(controlX)} ${round2(controlY)} ${round2(endX)} ${round2(endY)}`,
				startX: round2(startX),
				startY: round2(startY),
				endX: round2(endX),
				endY: round2(endY),
				controlX: round2(controlX),
				controlY: round2(controlY),
				labelX: round2(labelX),
				labelY: round2(labelY)
			};
		}
		/** Stroke width for an edge: 1 + 3 * total / maxWeight, clamped to 1..4 px. */
		function edgeStrokeWidth(total, maxWeight) {
			const max = Math.max(1, maxWeight);
			return Math.min(4, Math.max(1, 1 + 3 * total / max));
		}
		// \0dsh-css:src/client/views/GraphView.module.css.mjs
		const css$2 = ".swarm-GraphView-module_root{flex-direction:column;gap:10px;min-width:0;display:flex;container:swarm/inline-size}.swarm-GraphView-module_srOnly{clip:rect(0 0 0 0);white-space:nowrap;border:0;width:1px;height:1px;margin:-1px;padding:0;position:absolute;overflow:hidden}.swarm-GraphView-module_scopeRow{flex-wrap:wrap;align-items:center;gap:6px 8px;min-width:0;display:flex}.swarm-GraphView-module_scopeNote{min-width:0;color:var(--sw-fg-muted,#5d676f);overflow-wrap:anywhere;flex:140px;margin:0;font-size:11.5px;line-height:1.45}.swarm-GraphView-module_loadButton{border:1px solid color-mix(in srgb, var(--sw-primary,#007acc) 45%, var(--sw-border,#0000001a));background:color-mix(in srgb, var(--sw-primary,#007acc) 7%, transparent);height:28px;color:var(--sw-primary,#007acc);font:inherit;cursor:pointer;border-radius:7px;flex:none;padding:0 10px;font-size:11.5px;font-weight:550;line-height:1;transition:background-color .15s,border-color .15s}.swarm-GraphView-module_loadButton:hover:not(:disabled){background:color-mix(in srgb, var(--sw-primary,#007acc) 13%, transparent)}.swarm-GraphView-module_loadButton:disabled{opacity:.6;cursor:default}.swarm-GraphView-module_loadButton:focus-visible{outline:2px solid color-mix(in srgb, var(--sw-primary,#007acc) 70%, transparent);outline-offset:2px}.swarm-GraphView-module_loadError{color:var(--sw-error,#cb3d3d);overflow-wrap:anywhere;margin:0;font-size:11.5px;line-height:1.45}.swarm-GraphView-module_options{flex-wrap:wrap;align-items:center;gap:6px 8px;display:flex}.swarm-GraphView-module_toggle{border:1px solid var(--sw-border,#0000001a);height:26px;color:var(--sw-fg-muted,#5d676f);font:inherit;white-space:nowrap;cursor:pointer;background:0 0;border-radius:999px;align-items:center;padding:0 9px;font-size:11.5px;font-weight:500;line-height:1;transition:background-color .15s,border-color .15s,color .15s;display:inline-flex}.swarm-GraphView-module_toggle:hover{background:var(--sw-fill,#0000000f);color:var(--sw-fg,#1d1f21)}.swarm-GraphView-module_toggleOn{border-color:color-mix(in srgb, var(--sw-primary,#007acc) 55%, transparent);background:color-mix(in srgb, var(--sw-primary,#007acc) 10%, transparent);color:var(--sw-primary,#007acc)}.swarm-GraphView-module_toggleOn:hover{background:color-mix(in srgb, var(--sw-primary,#007acc) 15%, transparent);color:var(--sw-primary,#007acc)}.swarm-GraphView-module_toggle:focus-visible{outline:2px solid color-mix(in srgb, var(--sw-primary,#007acc) 70%, transparent);outline-offset:2px}.swarm-GraphView-module_hiddenNote{color:var(--sw-fg-muted,#5d676f);font-size:11px;line-height:16px}.swarm-GraphView-module_replayBar{border:1px solid var(--sw-card-border,#00000014);background:var(--sw-card,#fff);box-sizing:border-box;border-radius:10px;flex-direction:column;gap:6px;padding:8px 10px;display:flex}.swarm-GraphView-module_replayRow{align-items:center;gap:6px;min-width:0;display:flex}.swarm-GraphView-module_playButtons{flex:none;align-items:center;gap:2px;display:inline-flex}.swarm-GraphView-module_iconButton{width:28px;height:28px;color:var(--sw-fg-2,#3d4348);cursor:pointer;background:0 0;border:none;border-radius:6px;justify-content:center;align-items:center;padding:0;transition:background-color .15s,color .15s;display:inline-flex}.swarm-GraphView-module_iconButton:hover:not(:disabled){background:var(--sw-fill,#0000000f);color:var(--sw-fg,#1d1f21)}.swarm-GraphView-module_iconButton:disabled{opacity:.35;cursor:default}.swarm-GraphView-module_playButton{background:var(--sw-fill,#0000000f);color:var(--sw-fg,#1d1f21)}.swarm-GraphView-module_playButton:hover:not(:disabled){background:color-mix(in srgb, var(--sw-fg,#1d1f21) 12%, transparent)}.swarm-GraphView-module_iconButton:focus-visible{outline:2px solid color-mix(in srgb, var(--sw-primary,#007acc) 70%, transparent);outline-offset:1px}.swarm-GraphView-module_slider{cursor:pointer;-webkit-appearance:none;appearance:none;--sw-replay-pct:0%;background:0 0;flex:60px;min-width:60px;height:18px;margin:0;padding:0}.swarm-GraphView-module_slider::-webkit-slider-runnable-track{background:linear-gradient(to right, var(--sw-fg-2,#3d4348) 0%, var(--sw-fg-2,#3d4348) var(--sw-replay-pct), color-mix(in srgb, var(--sw-fg,#1d1f21) 12%, transparent) var(--sw-replay-pct), color-mix(in srgb, var(--sw-fg,#1d1f21) 12%, transparent) 100%);border-radius:999px;height:3px}.swarm-GraphView-module_slider::-webkit-slider-thumb{border:2px solid var(--sw-bg,#f7f7f8);background:var(--sw-fg-2,#3d4348);width:12px;height:12px;box-shadow:0 0 0 1px color-mix(in srgb, var(--sw-fg,#1d1f21) 22%, transparent);-webkit-appearance:none;appearance:none;border-radius:50%;margin-top:-4.5px}.swarm-GraphView-module_slider::-moz-range-track{background:color-mix(in srgb, var(--sw-fg,#1d1f21) 12%, transparent);border-radius:999px;height:3px}.swarm-GraphView-module_slider::-moz-range-progress{background:var(--sw-fg-2,#3d4348);border-radius:999px;height:3px}.swarm-GraphView-module_slider::-moz-range-thumb{border:2px solid var(--sw-bg,#f7f7f8);background:var(--sw-fg-2,#3d4348);border-radius:50%;width:10px;height:10px}.swarm-GraphView-module_slider:focus-visible{outline:2px solid color-mix(in srgb, var(--sw-primary,#007acc) 70%, transparent);outline-offset:2px;border-radius:6px}.swarm-GraphView-module_liveButton{border:1px solid var(--sw-border,#0000001a);height:26px;color:var(--sw-fg-muted,#5d676f);font:inherit;white-space:nowrap;cursor:pointer;background:0 0;border-radius:999px;flex:none;align-items:center;gap:5px;padding:0 9px;font-size:11.5px;font-weight:550;line-height:1;transition:background-color .15s,border-color .15s,color .15s;display:inline-flex}.swarm-GraphView-module_liveButton:hover{background:var(--sw-fill,#0000000f);color:var(--sw-fg,#1d1f21)}.swarm-GraphView-module_liveButtonOn{border-color:color-mix(in srgb, var(--sw-success,#63984f) 42%, transparent);background:color-mix(in srgb, var(--sw-success,#63984f) 10%, transparent);color:var(--sw-success,#63984f)}.swarm-GraphView-module_liveButtonOn:hover{background:color-mix(in srgb, var(--sw-success,#63984f) 15%, transparent);color:var(--sw-success,#63984f)}.swarm-GraphView-module_liveButton:focus-visible{outline:2px solid color-mix(in srgb, var(--sw-primary,#007acc) 70%, transparent);outline-offset:2px}.swarm-GraphView-module_liveDot{background:var(--sw-fg-faint,#9da5ab);border-radius:50%;width:6px;height:6px}.swarm-GraphView-module_liveButtonOn .swarm-GraphView-module_liveDot{background:var(--sw-success,#63984f);animation:2.4s ease-out infinite swarm-GraphView-module_swarm-graph-live}.swarm-GraphView-module_replayMetaRow{flex-wrap:wrap;align-items:center;gap:6px 8px;min-width:0;display:flex}.swarm-GraphView-module_replayPosition{min-width:0;color:var(--sw-fg-muted,#5d676f);font-variant-numeric:tabular-nums;text-overflow:ellipsis;white-space:nowrap;flex:140px;font-size:11.5px;line-height:16px;overflow:hidden}.swarm-GraphView-module_pacing{border:1px solid var(--sw-border,#0000001a);border-radius:6px;flex:none;display:inline-flex;overflow:hidden}.swarm-GraphView-module_segment{height:24px;color:var(--sw-fg-muted,#5d676f);font:inherit;white-space:nowrap;cursor:pointer;background:0 0;border:none;padding:0 8px;font-size:11px;line-height:1}.swarm-GraphView-module_segment+.swarm-GraphView-module_segment{border-left:1px solid var(--sw-border,#0000001a)}.swarm-GraphView-module_segment:hover{color:var(--sw-fg,#1d1f21)}.swarm-GraphView-module_segmentOn{background:var(--sw-fill,#0000000f);color:var(--sw-fg,#1d1f21);font-weight:600}.swarm-GraphView-module_segment:focus-visible{outline:2px solid color-mix(in srgb, var(--sw-primary,#007acc) 70%, transparent);outline-offset:-2px}.swarm-GraphView-module_speed{color:var(--sw-fg-muted,#5d676f);flex:none;align-items:center;gap:4px;font-size:11px;line-height:16px;display:inline-flex}.swarm-GraphView-module_speedLabel{white-space:nowrap}.swarm-GraphView-module_speedSelect{border:1px solid var(--sw-border,#0000001a);background:var(--sw-field,#0000000a);height:24px;color:var(--sw-fg-2,#3d4348);font:inherit;cursor:pointer;border-radius:6px;padding:0 4px;font-size:11px}.swarm-GraphView-module_speedSelect:focus-visible{outline:2px solid color-mix(in srgb, var(--sw-primary,#007acc) 70%, transparent);outline-offset:2px}.swarm-GraphView-module_replayHint{color:var(--sw-fg-faint,#9da5ab);margin:0;font-size:10.5px;line-height:14px}.swarm-GraphView-module_graphStage{scrollbar-width:thin;width:100%;position:relative;overflow:auto hidden}.swarm-GraphView-module_graphCanvas{margin:0 auto;position:relative}.swarm-GraphView-module_svg{pointer-events:none;display:block;overflow:visible}.swarm-GraphView-module_edgeGroup{pointer-events:none}.swarm-GraphView-module_edgePath{fill:none;stroke:var(--sw-fg-2,#3d4348);stroke-opacity:.34;stroke-linecap:round;pointer-events:stroke;transition:stroke-opacity .18s,stroke .18s}.swarm-GraphView-module_edgePath.swarm-GraphView-module_edgeBroadcast{stroke-dasharray:4 4;stroke-opacity:.26}.swarm-GraphView-module_edgePath.swarm-GraphView-module_edgeMuted{stroke-opacity:.12}.swarm-GraphView-module_edgePath.swarm-GraphView-module_edgeCurrent{stroke:var(--sw-primary,#007acc);stroke-opacity:.92}.swarm-GraphView-module_edgeCount{fill:var(--sw-fg-muted,#5d676f);stroke:var(--sw-bg,#f7f7f8);stroke-width:4px;stroke-linejoin:round;paint-order:stroke;font-variant-numeric:tabular-nums;pointer-events:none;user-select:none;font-size:10px;font-weight:600}.swarm-GraphView-module_edgeCountBroadcast{font-size:8px;font-weight:600}.swarm-GraphView-module_edgeCountMuted{opacity:.35}.swarm-GraphView-module_edgeCountCurrent{fill:var(--sw-primary,#007acc)}.swarm-GraphView-module_nodeLayer{pointer-events:none;position:absolute;inset:0}.swarm-GraphView-module_node{border:1px solid color-mix(in srgb, var(--sw-fg,#1d1f21) 22%, transparent);background:var(--sw-bg,#f7f7f8);color:var(--sw-fg,#1d1f21);font:inherit;white-space:nowrap;cursor:pointer;pointer-events:auto;box-sizing:border-box;border-radius:999px;align-items:center;gap:4px;padding:0 8px 0 6px;font-size:12px;font-weight:500;line-height:1;transition:border-color .15s,background-color .15s,opacity .2s,box-shadow .15s;display:inline-flex;position:absolute;overflow:visible;transform:translate(-50%,-50%)}.swarm-GraphView-module_node:hover{border-color:color-mix(in srgb, var(--sw-fg,#1d1f21) 48%, transparent)}.swarm-GraphView-module_node:focus-visible{outline:2px solid var(--sw-primary,#007acc);outline-offset:3px}.swarm-GraphView-module_nodeCoordinator{border-color:color-mix(in srgb, var(--sw-warning,#bca136) 52%, var(--sw-border,#0000001a))}.swarm-GraphView-module_nodeCurrent{border-color:var(--sw-primary,#007acc);background:color-mix(in srgb, var(--sw-primary,#007acc) 9%, var(--sw-bg,#f7f7f8));box-shadow:0 0 0 1px color-mix(in srgb, var(--sw-primary,#007acc) 30%, transparent)}.swarm-GraphView-module_nodeFocus{outline:2px solid var(--sw-primary,#007acc);outline-offset:3px}.swarm-GraphView-module_nodeInactive{opacity:.32}.swarm-GraphView-module_nodeInactive:hover{opacity:.72}.swarm-GraphView-module_nodeUnaddressed:after{content:\"\";border:1px dashed color-mix(in srgb, var(--sw-fg,#1d1f21) 36%, transparent);pointer-events:none;border-radius:999px;position:absolute;inset:-4px}.swarm-GraphView-module_nodeName{text-overflow:ellipsis;white-space:nowrap;flex:auto;min-width:0;overflow:hidden}.swarm-GraphView-module_nodeDot{background:var(--sw-fg-faint,#9da5ab);box-sizing:border-box;border-radius:50%;flex:none;width:7px;height:7px}.swarm-GraphView-module_nodeDot[data-status=working],.swarm-GraphView-module_nodeDot[data-status=done]{background:var(--sw-success,#63984f)}.swarm-GraphView-module_nodeDot[data-status=done]{opacity:.78}.swarm-GraphView-module_nodeDot[data-status=starting],.swarm-GraphView-module_nodeDot[data-status=waiting]{border:1.5px solid var(--sw-warning,#bca136);background:0 0}.swarm-GraphView-module_nodeDot[data-status=failed]{background:var(--sw-error,#cb3d3d)}.swarm-GraphView-module_nodeDot[data-status=stopped],.swarm-GraphView-module_nodeDot[data-status=removed]{background:var(--sw-fg-faint,#9da5ab)}.swarm-GraphView-module_allBadge{border:1px solid color-mix(in srgb, var(--sw-fg,#1d1f21) 18%, transparent);background:var(--sw-bg,#f7f7f8);height:14px;color:var(--sw-fg-2,#3d4348);font-variant-numeric:tabular-nums;white-space:nowrap;pointer-events:none;box-sizing:border-box;border-radius:999px;justify-content:center;align-items:center;padding:0 5px;font-size:9px;font-weight:600;line-height:1;display:inline-flex;position:absolute;top:-18px;left:50%;transform:translate(-50%)}.swarm-GraphView-module_legend{color:var(--sw-fg-muted,#5d676f);flex-wrap:wrap;align-items:center;gap:4px 14px;margin:0;padding:0;font-size:11px;line-height:16px;list-style:none;display:flex}.swarm-GraphView-module_legendItem{white-space:nowrap;align-items:center;gap:5px;display:inline-flex}.swarm-GraphView-module_legendSample{flex:none;width:22px;height:10px;display:inline-block;position:relative}.swarm-GraphView-module_legendSample:before{content:\"\";background:var(--sw-fg-2,#3d4348);border-radius:1px;height:1.5px;margin-top:-.75px;position:absolute;top:50%;left:0;right:0}.swarm-GraphView-module_legendSampleDashed:before{background:repeating-linear-gradient(90deg, var(--sw-fg-2,#3d4348) 0 4px, transparent 4px 8px)}.swarm-GraphView-module_legendRing{border:1px dashed color-mix(in srgb, var(--sw-fg,#1d1f21) 36%, transparent);box-sizing:border-box;border-radius:999px;flex:none;width:16px;height:10px;display:inline-block}.swarm-GraphView-module_legendBadge{border:1px solid color-mix(in srgb, var(--sw-fg,#1d1f21) 18%, transparent);background:var(--sw-bg,#f7f7f8);height:14px;color:var(--sw-fg-2,#3d4348);white-space:nowrap;box-sizing:border-box;border-radius:999px;flex:none;align-items:center;padding:0 5px;font-size:9px;font-weight:600;line-height:1;display:inline-flex}.swarm-GraphView-module_caption{border:1px solid var(--sw-card-border,#00000014);background:color-mix(in srgb, var(--sw-fg,#1d1f21) 5%, var(--sw-card,#fff));border-radius:10px;padding:10px 12px}.swarm-GraphView-module_captionHead{color:var(--sw-fg-muted,#5d676f);flex-wrap:wrap;align-items:center;gap:4px 7px;font-size:11.5px;line-height:16px;display:flex}.swarm-GraphView-module_captionKicker{color:var(--sw-fg-faint,#9da5ab);letter-spacing:.04em;text-transform:uppercase;font-size:10px;font-weight:600}.swarm-GraphView-module_captionAuthor{color:var(--sw-fg,#1d1f21);align-items:center;gap:4px;font-size:12.5px;font-weight:600;display:inline-flex}.swarm-GraphView-module_captionDot{width:7px;height:7px;box-shadow:0 0 0 1.5px var(--sw-card,#fff);border-radius:50%;flex:none}.swarm-GraphView-module_captionTo{min-width:0;color:var(--sw-fg-2,#3d4348);overflow-wrap:anywhere}.swarm-GraphView-module_captionMeta{font-variant-numeric:tabular-nums;white-space:nowrap;margin-left:auto}.swarm-GraphView-module_captionBody{overscroll-behavior:contain;scrollbar-width:thin;max-height:10.5em;margin-top:6px;overflow-y:auto}.swarm-GraphView-module_emptyCard{border:1px dashed var(--sw-border,#0000001a);background:var(--sw-card,#fff);text-align:center;border-radius:10px;flex-direction:column;align-items:center;gap:4px;padding:24px 16px;display:flex}.swarm-GraphView-module_emptyTitle{color:var(--sw-fg,#1d1f21);margin:0;font-size:13px;font-weight:600;line-height:20px}.swarm-GraphView-module_emptyBody{max-width:290px;color:var(--sw-fg-muted,#5d676f);overflow-wrap:anywhere;margin:0;font-size:12px;line-height:1.55}@keyframes swarm-GraphView-module_swarm-graph-live{0%{box-shadow:0 0 0 0 color-mix(in srgb, var(--sw-success,#63984f) 45%, transparent)}70%{box-shadow:0 0 0 5px #0000}to{box-shadow:0 0 #0000}}@container swarm (width<=430px){.swarm-GraphView-module_replayBar{padding:8px}.swarm-GraphView-module_replayMetaRow{gap:5px 6px}.swarm-GraphView-module_replayPosition{flex-basis:100%}.swarm-GraphView-module_legend{gap:4px 10px}.swarm-GraphView-module_scopeNote{font-size:11px}.swarm-GraphView-module_caption{padding:9px 10px}}@media (prefers-reduced-motion:reduce){.swarm-GraphView-module_loadButton,.swarm-GraphView-module_toggle,.swarm-GraphView-module_iconButton,.swarm-GraphView-module_liveButton,.swarm-GraphView-module_edgePath,.swarm-GraphView-module_node{transition:none}.swarm-GraphView-module_liveButtonOn .swarm-GraphView-module_liveDot{animation:none}}";
		const tagId$2 = "dsh-agyswarmplus/GraphView.module.css";
		if (typeof document !== "undefined") {
			const selector = "style[data-plugin-css=" + JSON.stringify(tagId$2) + "]";
			let tag = document.querySelector(selector);
			if (tag === null) {
				tag = document.createElement("style");
				tag.dataset.plugin = "dsh-agyswarmplus";
				tag.dataset.pluginCss = tagId$2;
				document.head.appendChild(tag);
			}
			if (tag.textContent !== css$2) tag.textContent = css$2;
		}
		var GraphView_module_css_default = {
			"allBadge": "swarm-GraphView-module_allBadge",
			"caption": "swarm-GraphView-module_caption",
			"captionAuthor": "swarm-GraphView-module_captionAuthor",
			"captionBody": "swarm-GraphView-module_captionBody",
			"captionDot": "swarm-GraphView-module_captionDot",
			"captionHead": "swarm-GraphView-module_captionHead",
			"captionKicker": "swarm-GraphView-module_captionKicker",
			"captionMeta": "swarm-GraphView-module_captionMeta",
			"captionTo": "swarm-GraphView-module_captionTo",
			"edgeBroadcast": "swarm-GraphView-module_edgeBroadcast",
			"edgeCount": "swarm-GraphView-module_edgeCount",
			"edgeCountBroadcast": "swarm-GraphView-module_edgeCountBroadcast",
			"edgeCountCurrent": "swarm-GraphView-module_edgeCountCurrent",
			"edgeCountMuted": "swarm-GraphView-module_edgeCountMuted",
			"edgeCurrent": "swarm-GraphView-module_edgeCurrent",
			"edgeGroup": "swarm-GraphView-module_edgeGroup",
			"edgeMuted": "swarm-GraphView-module_edgeMuted",
			"edgePath": "swarm-GraphView-module_edgePath",
			"emptyBody": "swarm-GraphView-module_emptyBody",
			"emptyCard": "swarm-GraphView-module_emptyCard",
			"emptyTitle": "swarm-GraphView-module_emptyTitle",
			"graphCanvas": "swarm-GraphView-module_graphCanvas",
			"graphStage": "swarm-GraphView-module_graphStage",
			"hiddenNote": "swarm-GraphView-module_hiddenNote",
			"iconButton": "swarm-GraphView-module_iconButton",
			"legend": "swarm-GraphView-module_legend",
			"legendBadge": "swarm-GraphView-module_legendBadge",
			"legendItem": "swarm-GraphView-module_legendItem",
			"legendRing": "swarm-GraphView-module_legendRing",
			"legendSample": "swarm-GraphView-module_legendSample",
			"legendSampleDashed": "swarm-GraphView-module_legendSampleDashed",
			"liveButton": "swarm-GraphView-module_liveButton",
			"liveButtonOn": "swarm-GraphView-module_liveButtonOn",
			"liveDot": "swarm-GraphView-module_liveDot",
			"loadButton": "swarm-GraphView-module_loadButton",
			"loadError": "swarm-GraphView-module_loadError",
			"node": "swarm-GraphView-module_node",
			"nodeCoordinator": "swarm-GraphView-module_nodeCoordinator",
			"nodeCurrent": "swarm-GraphView-module_nodeCurrent",
			"nodeDot": "swarm-GraphView-module_nodeDot",
			"nodeFocus": "swarm-GraphView-module_nodeFocus",
			"nodeInactive": "swarm-GraphView-module_nodeInactive",
			"nodeLayer": "swarm-GraphView-module_nodeLayer",
			"nodeName": "swarm-GraphView-module_nodeName",
			"nodeUnaddressed": "swarm-GraphView-module_nodeUnaddressed",
			"options": "swarm-GraphView-module_options",
			"pacing": "swarm-GraphView-module_pacing",
			"playButton": "swarm-GraphView-module_playButton",
			"playButtons": "swarm-GraphView-module_playButtons",
			"replayBar": "swarm-GraphView-module_replayBar",
			"replayHint": "swarm-GraphView-module_replayHint",
			"replayMetaRow": "swarm-GraphView-module_replayMetaRow",
			"replayPosition": "swarm-GraphView-module_replayPosition",
			"replayRow": "swarm-GraphView-module_replayRow",
			"root": "swarm-GraphView-module_root",
			"scopeNote": "swarm-GraphView-module_scopeNote",
			"scopeRow": "swarm-GraphView-module_scopeRow",
			"segment": "swarm-GraphView-module_segment",
			"segmentOn": "swarm-GraphView-module_segmentOn",
			"slider": "swarm-GraphView-module_slider",
			"speed": "swarm-GraphView-module_speed",
			"speedLabel": "swarm-GraphView-module_speedLabel",
			"speedSelect": "swarm-GraphView-module_speedSelect",
			"srOnly": "swarm-GraphView-module_srOnly",
			"svg": "swarm-GraphView-module_svg",
			"swarm-graph-live": "swarm-GraphView-module_swarm-graph-live",
			"toggle": "swarm-GraphView-module_toggle",
			"toggleOn": "swarm-GraphView-module_toggleOn"
		};
		// src/client/views/GraphView.tsx
		/**
		* Graph view: who mentions whom.
		*
		* Pill nodes (ellipse up to 16 nodes, wrapped rows above that) are overlaid as
		* real HTML buttons on top of an SVG edge layer. Edge counts, @all badges,
		* unaddressed rings and replay prefixes come from the pure shared graph math;
		* this view only lays out, draws, and steps through that state. A loaded
		* message window can be widened to the complete graph via `fetchGraph`, and
		* late snapshot messages are appended onto a loaded full graph by sequence.
		*/
		function readGraphMessageText(message) {
			const candidate = message.text;
			return typeof candidate === "string" ? candidate : void 0;
		}
		/** Mention-weight graph with replay, full-history loading, and live updates. */
		function GraphView({ members, messages, head, windowStart, sessionId, t, focusMember, onSelectMember, onJumpSeq, fetchGraph }) {
			const uid = (0, react.useId)().replace(/[^a-zA-Z0-9_-]/g, "");
			const markerBase = `swarm-arrow-${uid}`;
			const markerCurrent = `swarm-arrow-current-${uid}`;
			const [fullGraph, setFullGraph] = (0, react.useState)(null);
			const [loading, setLoading] = (0, react.useState)(false);
			const [loadError, setLoadError] = (0, react.useState)(null);
			const [replayIdx, setReplayIdx] = (0, react.useState)(null);
			const [playing, setPlaying] = (0, react.useState)(false);
			const [speed, setSpeed] = (0, react.useState)(1);
			const [pacing, setPacing] = (0, react.useState)("even");
			const [expandAll, setExpandAll] = (0, react.useState)(false);
			const [hideInactive, setHideInactive] = (0, react.useState)(false);
			const [width, setWidth] = (0, react.useState)(368);
			const merged = (0, react.useMemo)(() => mergeGraphWindow(fullGraph, messages), [fullGraph, messages]);
			const graphMessages = merged.graphMessages;
			const steps = merged.steps;
			const total = steps.length;
			const isReplaying = replayIdx !== null;
			const currentSeq = isReplaying ? replayIdx > 0 ? steps[replayIdx - 1] ?? 0 : 0 : void 0;
			const uptoSeq = isReplaying ? currentSeq : void 0;
			const graphState = (0, react.useMemo)(() => buildGraphState(graphMessages, members, {
				expandAll,
				hideInactive,
				uptoSeq,
				highlightCurrent: isReplaying
			}), [
				graphMessages,
				members,
				expandAll,
				hideInactive,
				uptoSeq,
				isReplaying
			]);
			const scope = (0, react.useMemo)(() => resolveGraphScope({
				fullGraph,
				window: merged,
				windowStart,
				head
			}), [
				fullGraph,
				merged,
				windowStart,
				head
			]);
			const gapKey = fullGraph !== null && merged.gap ? `${fullGraph.head}:${merged.baseLastSeq}:${merged.firstNewSeq ?? 0}` : null;
			const hiddenCount = members.length - graphState.nodes.length;
			const hasGraph = total > 0 && graphState.nodes.length > 0;
			const currentTargets = (0, react.useMemo)(() => new Set(graphState.current?.targets ?? []), [graphState]);
			const outgoingDirect = (0, react.useMemo)(() => {
				const map = /* @__PURE__ */ new Map();
				for (const edge of graphState.edges) map.set(edge.from, (map.get(edge.from) ?? 0) + edge.direct);
				return map;
			}, [graphState]);
			const layout = (0, react.useMemo)(() => layoutGraphNodes(graphState.nodes, width), [graphState.nodes, width]);
			const positionById = (0, react.useMemo)(() => new Map(layout.positions.map((position) => [position.id, position])), [layout]);
			const edgeViews = (0, react.useMemo)(() => {
				const views = [];
				for (const edge of graphState.edges) {
					if (edge.from === edge.to) continue;
					const from = positionById.get(edge.from);
					const to = positionById.get(edge.to);
					if (from === void 0 || to === void 0) continue;
					const geometry = buildEdgeGeometry(from, to);
					if (geometry === null) continue;
					const current = edge.current === true;
					views.push({
						edge,
						geometry,
						key: `${edge.from}>${edge.to}`,
						strokeWidth: edgeStrokeWidth(edge.total, graphState.maxWeight),
						current,
						muted: isReplaying && !current,
						broadcastOnly: edge.direct === 0 && edge.broadcast > 0
					});
				}
				views.sort((left, right) => {
					if (left.current !== right.current) return left.current ? 1 : -1;
					return left.edge.total - right.edge.total;
				});
				return views;
			}, [
				graphState.edges,
				graphState.maxWeight,
				positionById,
				isReplaying
			]);
			const messageBySeq = (0, react.useMemo)(() => new Map(graphMessages.map((message) => [message.seq, message])), [graphMessages]);
			const liveMessageBySeq = (0, react.useMemo)(() => new Map(messages.map((message) => [message.seq, message])), [messages]);
			const memberNames = (0, react.useMemo)(() => members.map((member) => member.name), [members]);
			const timeOfStep = (seq) => seq === void 0 ? 0 : messageBySeq.get(seq)?.time ?? 0;
			const firstTime = timeOfStep(steps[0]);
			const lastTime = timeOfStep(steps[total - 1]);
			const currentTime = (currentSeq !== void 0 && currentSeq > 0 ? messageBySeq.get(currentSeq) : void 0)?.time ?? 0;
			const shownIndex = replayIdx === null ? total : replayIdx;
			const canPrev = shownIndex > 0;
			const canNext = replayIdx !== null && replayIdx < total;
			const canPlay = total > 0;
			const positionText = isReplaying ? t("graph.replayLabel", {
				index: replayIdx ?? 0,
				total,
				seq: currentSeq ?? 0,
				time: currentSeq !== void 0 && currentSeq > 0 ? formatClock(currentTime) : "--:--"
			}) : t("graph.postsOver", {
				n: total,
				duration: formatDuration(Math.max(0, lastTime - firstTime))
			});
			const idxRef = (0, react.useRef)(null);
			const playingRef = (0, react.useRef)(false);
			const firstStepPendingRef = (0, react.useRef)(true);
			const stepsRef = (0, react.useRef)(steps);
			stepsRef.current = steps;
			const timerRef = (0, react.useRef)(null);
			const stageRef = (0, react.useRef)(null);
			const fetchGraphRef = (0, react.useRef)(fetchGraph);
			fetchGraphRef.current = fetchGraph;
			const tRef = (0, react.useRef)(t);
			tRef.current = t;
			const sessionIdRef = (0, react.useRef)(sessionId);
			sessionIdRef.current = sessionId;
			const previousSessionRef = (0, react.useRef)(sessionId);
			const requestIdRef = (0, react.useRef)(0);
			const gapKeyRef = (0, react.useRef)(gapKey);
			gapKeyRef.current = gapKey;
			const autoGapRef = (0, react.useRef)(null);
			const mountedRef = (0, react.useRef)(true);
			const applyIdx = (0, react.useCallback)((next) => {
				idxRef.current = next;
				setReplayIdx(next);
			}, []);
			const pause = (0, react.useCallback)(() => {
				playingRef.current = false;
				if (timerRef.current !== null) {
					window.clearTimeout(timerRef.current);
					timerRef.current = null;
				}
				setPlaying(false);
			}, []);
			const loadFullGraph = (0, react.useCallback)(async () => {
				const session = sessionIdRef.current;
				const requestId = requestIdRef.current + 1;
				requestIdRef.current = requestId;
				if (gapKeyRef.current !== null) autoGapRef.current = gapKeyRef.current;
				setLoading(true);
				setLoadError(null);
				try {
					const result = await fetchGraphRef.current();
					if (!mountedRef.current || requestId !== requestIdRef.current || sessionIdRef.current !== session) return;
					if (result === void 0) {
						setLoadError(tRef.current("graph.graphFailed"));
						return;
					}
					setFullGraph(result);
					pause();
					applyIdx(null);
				} catch {
					if (mountedRef.current && requestId === requestIdRef.current && sessionIdRef.current === session) setLoadError(tRef.current("graph.graphFailed"));
				} finally {
					if (mountedRef.current && requestId === requestIdRef.current) setLoading(false);
				}
			}, [applyIdx, pause]);
			const startPlayback = () => {
				const totalNow = stepsRef.current.length;
				if (totalNow === 0) return;
				const current = idxRef.current;
				const startIndex = current === null || current >= totalNow ? 0 : current;
				firstStepPendingRef.current = true;
				playingRef.current = true;
				setPlaying(true);
				if (startIndex !== current) applyIdx(startIndex);
			};
			const togglePlay = () => {
				if (playingRef.current) {
					pause();
					return;
				}
				startPlayback();
			};
			const stepPrev = () => {
				const totalNow = stepsRef.current.length;
				if (totalNow === 0) return;
				pause();
				const current = idxRef.current;
				applyIdx(Math.max(0, (current === null ? totalNow : current) - 1));
			};
			const stepNext = () => {
				const totalNow = stepsRef.current.length;
				if (totalNow === 0) return;
				const current = idxRef.current;
				if (current === null || current >= totalNow) return;
				pause();
				applyIdx(current + 1);
			};
			const jumpStart = () => {
				if (stepsRef.current.length === 0) return;
				pause();
				applyIdx(0);
			};
			const goLive = () => {
				pause();
				applyIdx(null);
			};
			const seek = (value) => {
				const totalNow = stepsRef.current.length;
				if (totalNow === 0) return;
				pause();
				applyIdx(Number.isFinite(value) ? Math.min(totalNow, Math.max(0, Math.round(value))) : 0);
			};
			(0, react.useEffect)(() => {
				mountedRef.current = true;
				return () => {
					mountedRef.current = false;
				};
			}, []);
			(0, react.useEffect)(() => {
				const element = stageRef.current;
				if (element === null) return;
				const apply = (next) => {
					const normalized = normalizeGraphWidth(next);
					setWidth((previous) => previous === normalized ? previous : normalized);
				};
				const measure = () => {
					apply(element.getBoundingClientRect().width);
				};
				measure();
				if (typeof ResizeObserver === "undefined") return;
				const observer = new ResizeObserver((entries) => {
					const entry = entries[0];
					if (entry !== void 0) apply(entry.contentRect.width);
				});
				observer.observe(element);
				return () => {
					observer.disconnect();
				};
			}, [hasGraph]);
			(0, react.useEffect)(() => {
				if (previousSessionRef.current === sessionId) return;
				previousSessionRef.current = sessionId;
				requestIdRef.current += 1;
				autoGapRef.current = null;
				setFullGraph(null);
				setLoadError(null);
				setLoading(false);
				pause();
				applyIdx(null);
			}, [
				sessionId,
				pause,
				applyIdx
			]);
			(0, react.useEffect)(() => {
				if (gapKey === null) {
					autoGapRef.current = null;
					return;
				}
				if (loading) return;
				if (autoGapRef.current === gapKey) return;
				autoGapRef.current = gapKey;
				loadFullGraph();
			}, [
				gapKey,
				loading,
				loadFullGraph
			]);
			(0, react.useEffect)(() => {
				if (total === 0) {
					if (replayIdx !== null) {
						pause();
						applyIdx(null);
					}
					return;
				}
				if (replayIdx !== null && replayIdx > total) applyIdx(total);
			}, [
				total,
				replayIdx,
				pause,
				applyIdx
			]);
			(0, react.useEffect)(() => {
				if (!playing) return;
				if (total === 0 || replayIdx === null || replayIdx >= total) {
					playingRef.current = false;
					setPlaying(false);
					return;
				}
				const delay = firstStepPendingRef.current ? 300 : delayForReplayStep(graphMessages, replayIdx + 1, pacing, speed);
				const timer = window.setTimeout(() => {
					if (!playingRef.current) return;
					firstStepPendingRef.current = false;
					const nextIndex = replayIdx + 1;
					if (nextIndex > total) {
						playingRef.current = false;
						setPlaying(false);
						return;
					}
					applyIdx(nextIndex);
					if (nextIndex >= total) {
						playingRef.current = false;
						setPlaying(false);
					}
				}, delay);
				timerRef.current = timer;
				return () => {
					window.clearTimeout(timer);
					if (timerRef.current === timer) timerRef.current = null;
				};
			}, [
				playing,
				replayIdx,
				total,
				graphMessages,
				pacing,
				speed,
				applyIdx
			]);
			(0, react.useEffect)(() => {
				if (scope.complete && loadError !== null) setLoadError(null);
			}, [scope.complete, loadError]);
			const keyboardRef = (0, react.useRef)({
				toggle: () => {},
				prev: () => {},
				next: () => {}
			});
			keyboardRef.current = {
				toggle: togglePlay,
				prev: stepPrev,
				next: stepNext
			};
			(0, react.useEffect)(() => {
				const onKeyDown = (event) => {
					if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.isComposing) return;
					if (stepsRef.current.length === 0) return;
					const target = event.target;
					if (typeof Element !== "undefined" && target instanceof Element) {
						if (target.closest("input, select, textarea, button, [role=\"tab\"], [contenteditable=\"true\"], [contenteditable=\"\"]") !== null) return;
					}
					if (event.key === " " || event.code === "Space" || event.key === "Spacebar") {
						if (event.repeat) return;
						event.preventDefault();
						keyboardRef.current.toggle();
						return;
					}
					if (event.key === "ArrowLeft") {
						event.preventDefault();
						keyboardRef.current.prev();
						return;
					}
					if (event.key === "ArrowRight") {
						event.preventDefault();
						keyboardRef.current.next();
					}
				};
				window.addEventListener("keydown", onKeyDown);
				return () => {
					window.removeEventListener("keydown", onKeyDown);
				};
			}, []);
			let caption = null;
			if (hasGraph && isReplaying && currentSeq !== void 0 && currentSeq > 0 && graphState.current !== null) {
				const currentState = graphState.current;
				const graphMessage = messageBySeq.get(currentSeq);
				const fullMessage = liveMessageBySeq.get(currentSeq);
				const author = currentState.from;
				const direct = graphMessage !== void 0 ? messageTargets(graphMessage, members, false).direct : currentState.direct;
				const names = [...graphMessage?.broadcast ?? currentState.broadcast ? [t("board.broadcast")] : [], ...direct.map((name) => `@${name}`)];
				const toText = names.length > 0 ? t("board.recipientTo", { names: names.join(" ") }) : t("graph.unaddressedBadge");
				const text = fullMessage?.text ?? (graphMessage !== void 0 ? readGraphMessageText(graphMessage) : void 0);
				caption = /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("section", {
					className: GraphView_module_css_default.caption,
					"data-graph-current": String(currentSeq),
					"aria-label": t("graph.currentPost"),
					children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: GraphView_module_css_default.captionHead,
						children: [
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
								className: GraphView_module_css_default.captionKicker,
								children: t("graph.currentPost")
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
								className: GraphView_module_css_default.captionAuthor,
								children: [
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
										className: GraphView_module_css_default.captionDot,
										style: { backgroundColor: beeColor(author) },
										"aria-hidden": "true"
									}),
									"@",
									author
								]
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
								className: GraphView_module_css_default.captionTo,
								children: toText
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
								className: GraphView_module_css_default.captionMeta,
								children: [
									"#",
									currentSeq,
									" · ",
									formatClock(currentTime)
								]
							})
						]
					}), text !== void 0 && text.trim() !== "" && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
						className: GraphView_module_css_default.captionBody,
						children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(RichText, {
							text,
							memberNames,
							onJumpSeq
						})
					})]
				});
			}
			const hiddenNoteVisible = graphState.hiddenInactive && hiddenCount > 0;
			const gapStale = fullGraph !== null && merged.gap && !loading && gapKey !== null && autoGapRef.current === gapKey;
			const showError = loadError !== null || gapStale;
			const legend = /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("ul", {
				className: GraphView_module_css_default.legend,
				"aria-label": t("graph.title"),
				children: [
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("li", {
						className: GraphView_module_css_default.legendItem,
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
							className: GraphView_module_css_default.legendSample,
							"aria-hidden": "true"
						}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: t("graph.legendDirect") })]
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("li", {
						className: GraphView_module_css_default.legendItem,
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
							className: `${GraphView_module_css_default.legendSample} ${GraphView_module_css_default.legendSampleDashed}`,
							"aria-hidden": "true"
						}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: t("graph.legendBroadcast") })]
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("li", {
						className: GraphView_module_css_default.legendItem,
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
							className: GraphView_module_css_default.legendRing,
							"aria-hidden": "true"
						}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: t("graph.legendUnaddressed") })]
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("li", {
						className: GraphView_module_css_default.legendItem,
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
							className: GraphView_module_css_default.legendBadge,
							"aria-hidden": "true",
							children: t("graph.broadcastBadge", { n: 2 })
						}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: t("graph.legendBadge") })]
					})
				]
			});
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("section", {
				className: GraphView_module_css_default.root,
				"data-swarm-graph": "",
				"data-graph-full": scope.complete ? "true" : void 0,
				"data-graph-partial": scope.complete ? void 0 : "true",
				"data-graph-head": merged.lastGraphSeq,
				"aria-label": t("graph.title"),
				children: [
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("h2", {
						className: GraphView_module_css_default.srOnly,
						children: t("graph.title")
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: GraphView_module_css_default.scopeRow,
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
							className: GraphView_module_css_default.scopeNote,
							"data-graph-scope": scope.complete ? "full" : "partial",
							children: scope.complete ? t("graph.scopeAll", { n: total }) : t("graph.scopePartial", {
								from: scope.from,
								to: scope.to
							})
						}), !scope.complete && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
							type: "button",
							className: GraphView_module_css_default.loadButton,
							onClick: () => {
								loadFullGraph();
							},
							disabled: loading,
							"data-load-full-graph": "",
							children: loading ? t("graph.loadingGraph") : t("graph.loadFullGraph")
						})]
					}),
					showError && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
						className: GraphView_module_css_default.loadError,
						role: "alert",
						"data-graph-error": "",
						children: t("graph.graphFailed")
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: GraphView_module_css_default.options,
						children: [
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
								type: "button",
								className: `${GraphView_module_css_default.toggle} ${hideInactive ? GraphView_module_css_default.toggleOn : ""}`,
								"aria-pressed": hideInactive,
								title: t("graph.hideInactiveHint"),
								onClick: () => {
									setHideInactive((value) => !value);
								},
								"data-graph-toggle": "hideInactive",
								children: t("graph.hideInactive")
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
								type: "button",
								className: `${GraphView_module_css_default.toggle} ${expandAll ? GraphView_module_css_default.toggleOn : ""}`,
								"aria-pressed": expandAll,
								title: t("graph.expandAllHint"),
								onClick: () => {
									setExpandAll((value) => !value);
								},
								"data-graph-toggle": "expandAll",
								children: t("graph.expandAll")
							}),
							hiddenNoteVisible && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
								className: GraphView_module_css_default.hiddenNote,
								"data-hidden-inactive-note": "",
								children: t("graph.hiddenInactiveNote", { n: hiddenCount })
							})
						]
					}),
					hasGraph && /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: GraphView_module_css_default.replayBar,
						role: "group",
						"aria-label": t("graph.tab"),
						"data-replay-bar": "",
						children: [
							/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
								className: GraphView_module_css_default.replayRow,
								children: [
									/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
										className: GraphView_module_css_default.playButtons,
										children: [
											/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
												type: "button",
												className: GraphView_module_css_default.iconButton,
												onClick: jumpStart,
												disabled: !canPrev,
												"aria-label": t("graph.replayStart"),
												title: t("graph.replayStart"),
												"data-replay-start": "",
												children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(IconSkipStart, { size: 14 })
											}),
											/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
												type: "button",
												className: GraphView_module_css_default.iconButton,
												onClick: stepPrev,
												disabled: !canPrev,
												"aria-label": t("graph.replayPrev"),
												title: t("graph.replayPrev"),
												"data-replay-prev": "",
												children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(IconStepBack, { size: 14 })
											}),
											/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
												type: "button",
												className: `${GraphView_module_css_default.iconButton} ${GraphView_module_css_default.playButton}`,
												onClick: togglePlay,
												disabled: !canPlay,
												"aria-label": playing ? t("graph.replayPause") : t("graph.replayPlay"),
												title: playing ? t("graph.replayPause") : t("graph.replayPlay"),
												"data-replay-play": "",
												children: playing ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(IconPause, { size: 15 }) : /* @__PURE__ */ (0, react_jsx_runtime.jsx)(IconPlay, { size: 15 })
											}),
											/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
												type: "button",
												className: GraphView_module_css_default.iconButton,
												onClick: stepNext,
												disabled: !canNext,
												"aria-label": t("graph.replayNext"),
												title: t("graph.replayNext"),
												"data-replay-next": "",
												children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(IconStepForward, { size: 14 })
											})
										]
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)("input", {
										type: "range",
										className: GraphView_module_css_default.slider,
										min: 0,
										max: total,
										step: 1,
										value: shownIndex,
										onChange: (event) => {
											seek(Number(event.currentTarget.value));
										},
										"aria-label": t("graph.replayPosition"),
										"aria-valuetext": positionText,
										style: { "--sw-replay-pct": `${total > 0 ? shownIndex / total * 100 : 0}%` },
										"data-replay-slider": ""
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("button", {
										type: "button",
										className: `${GraphView_module_css_default.liveButton} ${replayIdx === null ? GraphView_module_css_default.liveButtonOn : ""}`,
										onClick: goLive,
										"aria-pressed": replayIdx === null,
										title: t("graph.replayLive"),
										"data-replay-live": "",
										children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
											className: GraphView_module_css_default.liveDot,
											"aria-hidden": "true"
										}), t("graph.replayLive")]
									})
								]
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
								className: GraphView_module_css_default.replayMetaRow,
								children: [
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
										className: GraphView_module_css_default.replayPosition,
										"data-replay-position": "",
										"data-replay-state": isReplaying ? "replay" : "live",
										children: positionText
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
										className: GraphView_module_css_default.pacing,
										children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
											type: "button",
											className: `${GraphView_module_css_default.segment} ${pacing === "even" ? GraphView_module_css_default.segmentOn : ""}`,
											"aria-pressed": pacing === "even",
											onClick: () => {
												setPacing("even");
											},
											"data-pacing": "even",
											children: t("graph.evenPacing")
										}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
											type: "button",
											className: `${GraphView_module_css_default.segment} ${pacing === "real" ? GraphView_module_css_default.segmentOn : ""}`,
											"aria-pressed": pacing === "real",
											onClick: () => {
												setPacing("real");
											},
											"data-pacing": "real",
											children: t("graph.realPacing")
										})]
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("label", {
										className: GraphView_module_css_default.speed,
										children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
											className: GraphView_module_css_default.speedLabel,
											children: t("graph.speed")
										}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("select", {
											className: GraphView_module_css_default.speedSelect,
											value: speed,
											onChange: (event) => {
												const next = Number(event.currentTarget.value);
												if (Number.isFinite(next) && next > 0) setSpeed(next);
											},
											"aria-label": t("graph.speed"),
											"data-replay-speed": "",
											children: REPLAY_SPEEDS.map((value) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)("option", {
												value,
												children: `${value}×`
											}, value))
										})]
									})
								]
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
								className: GraphView_module_css_default.replayHint,
								children: t("graph.streamingHint")
							})
						]
					}),
					hasGraph ? /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
							className: GraphView_module_css_default.graphStage,
							ref: stageRef,
							children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
								className: GraphView_module_css_default.graphCanvas,
								style: {
									width: `${layout.width}px`,
									height: `${layout.height}px`
								},
								children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("svg", {
									className: GraphView_module_css_default.svg,
									width: layout.width,
									height: layout.height,
									viewBox: `0 0 ${layout.width} ${layout.height}`,
									role: "img",
									"aria-label": t("graph.title"),
									children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("defs", { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("marker", {
										id: markerBase,
										viewBox: "0 0 10 10",
										markerWidth: "8",
										markerHeight: "8",
										refX: "8.5",
										refY: "5",
										orient: "auto",
										markerUnits: "userSpaceOnUse",
										children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", {
											d: "M1,1.2 L9,5 L1,8.8 Q2.6,5 1,1.2 z",
											fill: "var(--sw-fg-2, #3d4348)",
											fillOpacity: "0.62"
										})
									}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("marker", {
										id: markerCurrent,
										viewBox: "0 0 10 10",
										markerWidth: "8",
										markerHeight: "8",
										refX: "8.5",
										refY: "5",
										orient: "auto",
										markerUnits: "userSpaceOnUse",
										children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", {
											d: "M1,1.2 L9,5 L1,8.8 Q2.6,5 1,1.2 z",
											fill: "var(--sw-primary, #007acc)"
										})
									})] }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("g", { children: edgeViews.map((view) => {
										const { edge, geometry } = view;
										const edgeTitle = t("graph.edgeTitle", {
											from: edge.from,
											to: edge.to,
											direct: edge.direct,
											broadcast: edge.broadcast
										});
										const pathClass = [
											GraphView_module_css_default.edgePath,
											view.broadcastOnly ? GraphView_module_css_default.edgeBroadcast : "",
											view.muted ? GraphView_module_css_default.edgeMuted : "",
											view.current ? GraphView_module_css_default.edgeCurrent : ""
										].filter(Boolean).join(" ");
										const countClass = [
											GraphView_module_css_default.edgeCount,
											view.muted ? GraphView_module_css_default.edgeCountMuted : "",
											view.current ? GraphView_module_css_default.edgeCountCurrent : ""
										].filter(Boolean).join(" ");
										return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("g", {
											className: GraphView_module_css_default.edgeGroup,
											"data-edge-from": edge.from,
											"data-edge-to": edge.to,
											"data-edge-direct": edge.direct,
											"data-edge-broadcast": edge.broadcast,
											"data-edge-total": edge.total,
											"data-edge-current": view.current ? "true" : void 0,
											"aria-label": edgeTitle,
											children: [
												/* @__PURE__ */ (0, react_jsx_runtime.jsx)("title", { children: edgeTitle }),
												/* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", {
													className: pathClass,
													d: geometry.d,
													strokeWidth: view.strokeWidth,
													markerEnd: `url(#${view.current ? markerCurrent : markerBase})`
												}),
												edge.total > 1 && /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("text", {
													className: countClass,
													x: geometry.labelX,
													y: geometry.labelY,
													textAnchor: "middle",
													dominantBaseline: "central",
													"aria-hidden": "true",
													children: [edge.direct, edge.broadcast > 0 && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("tspan", {
														className: GraphView_module_css_default.edgeCountBroadcast,
														dx: "1",
														dy: "-3",
														children: `+${edge.broadcast}`
													})]
												})
											]
										}, view.key);
									}) })]
								}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
									className: GraphView_module_css_default.nodeLayer,
									children: layout.positions.map((position) => {
										const node = position;
										const directOut = outgoingDirect.get(node.id) ?? 0;
										const broadcastPosts = graphState.broadcasts[node.id] ?? 0;
										const unaddressed = graphState.unaddressed[node.id] ?? 0;
										const isCurrent = node.current;
										const isTarget = currentTargets.has(node.id);
										const isFocus = focusMember === node.id;
										const isInactive = isReplaying && !node.active;
										const nodeClass = [
											GraphView_module_css_default.node,
											node.isCoordinator ? GraphView_module_css_default.nodeCoordinator : "",
											isCurrent || isTarget ? GraphView_module_css_default.nodeCurrent : "",
											isInactive ? GraphView_module_css_default.nodeInactive : "",
											isFocus ? GraphView_module_css_default.nodeFocus : "",
											unaddressed > 0 ? GraphView_module_css_default.nodeUnaddressed : ""
										].filter(Boolean).join(" ");
										const statusLabel = memberStatusLabel(node.status, t);
										const titleParts = [
											node.name,
											memberRoleLabel(node, t, node.isCoordinator),
											statusLabel,
											`${t("graph.edgeDirect")} ${directOut}`,
											`${t("graph.edgeBroadcast")} ${broadcastPosts}`
										];
										if (unaddressed > 0) titleParts.push(t("graph.unaddressed", { n: unaddressed }));
										if (!expandAll && broadcastPosts > 0) titleParts.push(t("graph.broadcastBadge", { n: broadcastPosts }));
										return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("button", {
											type: "button",
											className: nodeClass,
											style: {
												left: `${position.x}px`,
												top: `${position.y}px`,
												width: `${position.width}px`,
												height: `${position.height}px`
											},
											onClick: () => {
												onSelectMember?.(node.id);
											},
											"aria-label": t("graph.nodeAria", {
												name: node.name,
												status: statusLabel,
												direct: directOut,
												broadcast: broadcastPosts,
												unaddressed
											}),
											title: titleParts.join(" · "),
											"data-graph-node": node.id,
											"data-graph-status": node.status,
											"data-graph-sender": isCurrent ? "true" : void 0,
											"data-graph-target": isTarget ? "true" : void 0,
											"data-graph-focus": isFocus ? "true" : void 0,
											"data-graph-active": node.active ? "true" : "false",
											"data-graph-inactive": isInactive ? "true" : void 0,
											children: [
												/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Bee, {
													name: node.name,
													mood: moodOf(node.status, node.isCoordinator),
													width: 22,
													height: 18
												}),
												/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
													className: GraphView_module_css_default.nodeDot,
													"data-status": node.status,
													"aria-hidden": "true"
												}),
												/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
													className: GraphView_module_css_default.nodeName,
													children: node.name
												}),
												!expandAll && broadcastPosts > 0 && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
													className: GraphView_module_css_default.allBadge,
													"aria-hidden": "true",
													children: t("graph.broadcastBadge", { n: broadcastPosts })
												})
											]
										}, node.id);
									})
								})]
							})
						}),
						legend,
						caption
					] }) : /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: GraphView_module_css_default.emptyCard,
						"data-graph-empty": "",
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("h3", {
							className: GraphView_module_css_default.emptyTitle,
							children: t("graph.noMessages")
						}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
							className: GraphView_module_css_default.emptyBody,
							children: t("graph.noMessagesBody")
						})]
					}), legend] })
				]
			});
		}
		// \0dsh-css:src/client/views/RawView.module.css.mjs
		const css$1 = ".swarm-RawView-module_root{flex-direction:column;gap:10px;min-width:0;display:flex;container:swarm/inline-size}.swarm-RawView-module_srOnly{clip:rect(0 0 0 0);white-space:nowrap;border:0;width:1px;height:1px;margin:-1px;padding:0;position:absolute;overflow:hidden}.swarm-RawView-module_header{align-items:center;gap:8px;min-width:0;display:flex}.swarm-RawView-module_title{color:var(--sw-fg,#1d1f21);margin:0;font-size:14px;font-weight:600;line-height:20px}.swarm-RawView-module_note{color:var(--sw-fg-muted,#5d676f);overflow-wrap:anywhere;margin:-2px 0 0;font-size:11.5px;line-height:1.55}.swarm-RawView-module_disabledCard{border:1px dashed var(--sw-border,#0000001a);background:var(--sw-card,#fff);border-radius:10px;padding:12px 14px}.swarm-RawView-module_disabledText{color:var(--sw-fg-muted,#5d676f);overflow-wrap:anywhere;margin:0;font-size:12.5px;line-height:1.55}.swarm-RawView-module_metaGrid{grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:8px;margin:0;display:grid}.swarm-RawView-module_metaItem{border:1px solid var(--sw-card-border,#00000014);background:var(--sw-card,#fff);border-radius:8px;min-width:0;padding:8px 10px}.swarm-RawView-module_metaLabel{color:var(--sw-fg-muted,#5d676f);letter-spacing:.03em;text-transform:uppercase;margin:0;font-size:10.5px;font-weight:600;line-height:15px}.swarm-RawView-module_metaValue{color:var(--sw-fg,#1d1f21);overflow-wrap:anywhere;margin:2px 0 0;font-size:12.5px;line-height:1.45}.swarm-RawView-module_mono{font-family:var(--sw-mono,ui-monospace, monospace);font-size:11.5px}.swarm-RawView-module_tabular{font-variant-numeric:tabular-nums}.swarm-RawView-module_section{border:1px solid var(--sw-card-border,#00000014);background:var(--sw-card,#fff);border-radius:10px;min-width:0;padding:10px 12px}.swarm-RawView-module_sectionHead{flex-wrap:wrap;align-items:center;gap:4px 8px;margin-bottom:6px;display:flex}.swarm-RawView-module_sectionTitle{color:var(--sw-fg,#1d1f21);margin:0;font-size:12.5px;font-weight:600;line-height:18px}.swarm-RawView-module_sectionMeta{color:var(--sw-fg-muted,#5d676f);font-variant-numeric:tabular-nums;font-size:11px;line-height:16px}.swarm-RawView-module_empty{color:var(--sw-fg-muted,#5d676f);margin:2px 0;font-size:12px;line-height:1.5}.swarm-RawView-module_events{flex-direction:column;gap:0;margin:0;padding:0;list-style:none;display:flex}.swarm-RawView-module_eventRow{border-top:1px solid var(--sw-border,#0000001a);grid-template-columns:auto auto minmax(0,1fr);align-items:baseline;gap:3px 7px;padding:6px 0;display:grid}.swarm-RawView-module_eventRow:first-child{border-top:none;padding-top:2px}.swarm-RawView-module_eventRow:last-child{padding-bottom:0}.swarm-RawView-module_eventTime{color:var(--sw-fg-muted,#5d676f);font-family:var(--sw-mono,ui-monospace, monospace);font-variant-numeric:tabular-nums;white-space:nowrap;font-size:10.5px;line-height:16px}.swarm-RawView-module_eventKind{background:var(--sw-fill,#0000000f);max-width:96px;color:var(--sw-fg-2,#3d4348);font-family:var(--sw-mono,ui-monospace, monospace);text-overflow:ellipsis;white-space:nowrap;border-radius:4px;align-items:center;padding:1px 5px;font-size:10px;line-height:15px;display:inline-flex;overflow:hidden}.swarm-RawView-module_eventText{min-width:0;color:var(--sw-fg-2,#3d4348);overflow-wrap:anywhere;font-size:11.5px;line-height:1.5}.swarm-RawView-module_snapshotTools{align-items:center;gap:6px;margin-left:auto;display:inline-flex}.swarm-RawView-module_last20{color:var(--sw-fg-faint,#9da5ab);font-variant-numeric:tabular-nums;white-space:nowrap;font-size:10.5px}.swarm-RawView-module_copyButton{border:1px solid var(--sw-border,#0000001a);background:var(--sw-field,#0000000a);height:26px;color:var(--sw-fg-2,#3d4348);font:inherit;white-space:nowrap;cursor:pointer;border-radius:6px;align-items:center;gap:4px;padding:0 8px;font-size:11px;font-weight:500;line-height:1;transition:border-color .15s,background-color .15s,color .15s;display:inline-flex}.swarm-RawView-module_copyButton:hover{border-color:color-mix(in srgb, var(--sw-primary,#007acc) 42%, var(--sw-border,#0000001a));background:color-mix(in srgb, var(--sw-primary,#007acc) 7%, transparent);color:var(--sw-fg,#1d1f21)}.swarm-RawView-module_copyButton:focus-visible{outline:2px solid color-mix(in srgb, var(--sw-primary,#007acc) 70%, transparent);outline-offset:2px}.swarm-RawView-module_copyButtonDone{border-color:color-mix(in srgb, var(--sw-success,#63984f) 45%, transparent);background:color-mix(in srgb, var(--sw-success,#63984f) 10%, transparent);color:var(--sw-success,#63984f)}.swarm-RawView-module_copyButtonFailed{border-color:color-mix(in srgb, var(--sw-error,#cb3d3d) 45%, transparent);background:color-mix(in srgb, var(--sw-error,#cb3d3d) 9%, transparent);color:var(--sw-error,#cb3d3d)}.swarm-RawView-module_pre{border:1px solid var(--sw-border,#0000001a);background:var(--sw-field,#0000000a);max-height:420px;color:var(--sw-fg-2,#3d4348);font-family:var(--sw-mono,ui-monospace, monospace);tab-size:2;white-space:pre-wrap;overflow-wrap:anywhere;word-break:break-word;scrollbar-width:thin;border-radius:8px;margin:0;padding:10px 12px;font-size:11px;line-height:1.6;overflow:auto}.swarm-RawView-module_pre:focus-visible{outline:2px solid color-mix(in srgb, var(--sw-primary,#007acc) 70%, transparent);outline-offset:2px}@container swarm (width<=430px){.swarm-RawView-module_section{padding:9px 10px}.swarm-RawView-module_metaGrid{grid-template-columns:repeat(2,minmax(0,1fr))}.swarm-RawView-module_eventKind{max-width:72px}.swarm-RawView-module_pre{max-height:360px;padding:9px 10px}}@media (prefers-reduced-motion:reduce){.swarm-RawView-module_copyButton{transition:none}}";
		const tagId$1 = "dsh-agyswarmplus/RawView.module.css";
		if (typeof document !== "undefined") {
			const selector = "style[data-plugin-css=" + JSON.stringify(tagId$1) + "]";
			let tag = document.querySelector(selector);
			if (tag === null) {
				tag = document.createElement("style");
				tag.dataset.plugin = "dsh-agyswarmplus";
				tag.dataset.pluginCss = tagId$1;
				document.head.appendChild(tag);
			}
			if (tag.textContent !== css$1) tag.textContent = css$1;
		}
		var RawView_module_css_default = {
			"copyButton": "swarm-RawView-module_copyButton",
			"copyButtonDone": "swarm-RawView-module_copyButtonDone",
			"copyButtonFailed": "swarm-RawView-module_copyButtonFailed",
			"disabledCard": "swarm-RawView-module_disabledCard",
			"disabledText": "swarm-RawView-module_disabledText",
			"empty": "swarm-RawView-module_empty",
			"eventKind": "swarm-RawView-module_eventKind",
			"eventRow": "swarm-RawView-module_eventRow",
			"eventText": "swarm-RawView-module_eventText",
			"eventTime": "swarm-RawView-module_eventTime",
			"events": "swarm-RawView-module_events",
			"header": "swarm-RawView-module_header",
			"last20": "swarm-RawView-module_last20",
			"metaGrid": "swarm-RawView-module_metaGrid",
			"metaItem": "swarm-RawView-module_metaItem",
			"metaLabel": "swarm-RawView-module_metaLabel",
			"metaValue": "swarm-RawView-module_metaValue",
			"mono": "swarm-RawView-module_mono",
			"note": "swarm-RawView-module_note",
			"pre": "swarm-RawView-module_pre",
			"root": "swarm-RawView-module_root",
			"section": "swarm-RawView-module_section",
			"sectionHead": "swarm-RawView-module_sectionHead",
			"sectionMeta": "swarm-RawView-module_sectionMeta",
			"sectionTitle": "swarm-RawView-module_sectionTitle",
			"snapshotTools": "swarm-RawView-module_snapshotTools",
			"srOnly": "swarm-RawView-module_srOnly",
			"tabular": "swarm-RawView-module_tabular",
			"title": "swarm-RawView-module_title"
		};
		// src/client/views/RawView.tsx
		/**
		* Raw dev diagnostics: only the plugin's sanitized snapshot metadata, the
		* sanitized event stream, and a copyable JSON view. No credentials, env vars,
		* absolute paths, or other sessions are ever present here; the Host strips
		* them before the snapshot reaches the browser.
		*/
		const COPY_FEEDBACK_MS = 1500;
		const SNAPSHOT_MESSAGE_LIMIT = 20;
		/** Raw diagnostics for the current swarm (dev-gated by the Host). */
		function RawView({ t, locale, snapshot, messages, hostDevMode }) {
			const uid = (0, react.useId)().replace(/[^a-zA-Z0-9_-]/g, "");
			const [copyState, setCopyState] = (0, react.useState)("idle");
			const copyTimerRef = (0, react.useRef)(null);
			const dev = snapshot.dev;
			const disabled = !hostDevMode && dev === void 0;
			const events = dev?.events ?? [];
			const orderedEvents = (0, react.useMemo)(() => events.slice().reverse(), [events]);
			const lastMessages = (0, react.useMemo)(() => messages.slice(-20), [messages]);
			const snapshotPayload = (0, react.useMemo)(() => {
				if (disabled) return "";
				const payload = {
					swarmId: snapshot.swarmId,
					rootSessionId: snapshot.rootSessionId,
					title: snapshot.title,
					status: snapshot.status,
					createdAt: snapshot.createdAt,
					updatedAt: snapshot.updatedAt,
					revision: snapshot.revision,
					head: snapshot.head,
					etag: snapshot.etag,
					viewer: snapshot.viewer,
					members: snapshot.members,
					plan: snapshot.plan,
					channels: snapshot.channels,
					screenshots: snapshot.screenshots,
					summary: snapshot.summary,
					messages: lastMessages
				};
				if (dev !== void 0) payload.dev = {
					protocol: dev.protocol,
					dataRoot: dev.dataRoot,
					messageCount: dev.messageCount
				};
				return JSON.stringify(payload, null, 2);
			}, [
				disabled,
				snapshot,
				dev,
				lastMessages
			]);
			(0, react.useEffect)(() => () => {
				if (copyTimerRef.current !== null) {
					window.clearTimeout(copyTimerRef.current);
					copyTimerRef.current = null;
				}
			}, []);
			const copySnapshot = async () => {
				if (copyTimerRef.current !== null) {
					window.clearTimeout(copyTimerRef.current);
					copyTimerRef.current = null;
				}
				let next;
				try {
					const clipboard = typeof navigator === "undefined" ? void 0 : navigator.clipboard;
					if (clipboard === void 0 || typeof clipboard.writeText !== "function") throw new Error("clipboard-unavailable");
					await clipboard.writeText(snapshotPayload);
					next = "copied";
				} catch {
					next = "failed";
				}
				setCopyState(next);
				copyTimerRef.current = window.setTimeout(() => {
					copyTimerRef.current = null;
					setCopyState("idle");
				}, COPY_FEEDBACK_MS);
			};
			if (disabled) return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("section", {
				className: RawView_module_css_default.root,
				"data-raw-view": "",
				"data-raw-disabled": "true",
				children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("header", {
					className: RawView_module_css_default.header,
					children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("h2", {
						className: RawView_module_css_default.title,
						children: t("raw.title")
					})
				}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
					className: RawView_module_css_default.disabledCard,
					"data-raw-disabled-card": "",
					children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
						className: RawView_module_css_default.disabledText,
						children: t("raw.devDisabled")
					})
				})]
			});
			const dataRoot = dev?.dataRoot !== void 0 && dev.dataRoot !== "" ? dev.dataRoot : t("common.unknown");
			const messageCount = dev?.messageCount ?? messages.length;
			const protocol = dev?.protocol ?? 1;
			const copyLabel = copyState === "copied" ? t("action.copied") : copyState === "failed" ? t("action.copyFailed") : t("action.copy");
			const truncatedMessages = messages.length > SNAPSHOT_MESSAGE_LIMIT;
			const orderHint = locale.startsWith("zh") ? "最新在前" : "newest first";
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("section", {
				className: RawView_module_css_default.root,
				"data-raw-view": "",
				children: [
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("header", {
						className: RawView_module_css_default.header,
						children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("h2", {
							className: RawView_module_css_default.title,
							children: t("raw.title")
						})
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
						className: RawView_module_css_default.note,
						children: t("raw.note")
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("dl", {
						className: RawView_module_css_default.metaGrid,
						children: [
							/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
								className: RawView_module_css_default.metaItem,
								"data-meta": "dataRoot",
								children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("dt", {
									className: RawView_module_css_default.metaLabel,
									children: t("raw.dataRoot")
								}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("dd", {
									className: `${RawView_module_css_default.metaValue} ${RawView_module_css_default.mono}`,
									children: dataRoot
								})]
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
								className: RawView_module_css_default.metaItem,
								"data-meta": "messages",
								children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("dt", {
									className: RawView_module_css_default.metaLabel,
									children: t("raw.messageCount")
								}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("dd", {
									className: `${RawView_module_css_default.metaValue} ${RawView_module_css_default.tabular}`,
									children: messageCount
								})]
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
								className: RawView_module_css_default.metaItem,
								"data-meta": "protocol",
								children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("dt", {
									className: RawView_module_css_default.metaLabel,
									children: t("raw.protocol")
								}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("dd", {
									className: `${RawView_module_css_default.metaValue} ${RawView_module_css_default.tabular}`,
									children: ["v", protocol]
								})]
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
								className: RawView_module_css_default.metaItem,
								"data-meta": "head",
								children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("dt", {
									className: RawView_module_css_default.metaLabel,
									children: "head / rev"
								}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("dd", {
									className: `${RawView_module_css_default.metaValue} ${RawView_module_css_default.tabular}`,
									children: [
										"#",
										snapshot.head,
										" · rev ",
										snapshot.revision
									]
								})]
							})
						]
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("section", {
						className: RawView_module_css_default.section,
						"data-raw-events": "",
						"aria-labelledby": `${uid}-events`,
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
							className: RawView_module_css_default.sectionHead,
							children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("h3", {
								className: RawView_module_css_default.sectionTitle,
								id: `${uid}-events`,
								children: t("raw.events")
							}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
								className: RawView_module_css_default.sectionMeta,
								children: [events.length, events.length > 0 ? ` · ${orderHint}` : ""]
							})]
						}), orderedEvents.length === 0 ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
							className: RawView_module_css_default.empty,
							children: t("raw.empty")
						}) : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("ol", {
							className: RawView_module_css_default.events,
							"data-order": "newest-first",
							children: orderedEvents.map((event, index) => /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("li", {
								className: RawView_module_css_default.eventRow,
								"data-event-kind": event.kind,
								children: [
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)("time", {
										className: RawView_module_css_default.eventTime,
										title: formatDateTime(event.time, locale),
										children: formatClock(event.time)
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
										className: RawView_module_css_default.eventKind,
										title: event.kind,
										children: event.kind
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
										className: RawView_module_css_default.eventText,
										children: event.text
									})
								]
							}, `${event.time}-${events.length - 1 - index}`))
						})]
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("section", {
						className: RawView_module_css_default.section,
						"data-raw-snapshot": "",
						"aria-labelledby": `${uid}-snapshot`,
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
							className: RawView_module_css_default.sectionHead,
							children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("h3", {
								className: RawView_module_css_default.sectionTitle,
								id: `${uid}-snapshot`,
								children: t("raw.snapshot")
							}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
								className: RawView_module_css_default.snapshotTools,
								children: [
									truncatedMessages && /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
										className: RawView_module_css_default.last20,
										"data-snapshot-note": "",
										children: [
											"(last ",
											SNAPSHOT_MESSAGE_LIMIT,
											")"
										]
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("button", {
										type: "button",
										className: `${RawView_module_css_default.copyButton} ${copyState === "copied" ? RawView_module_css_default.copyButtonDone : copyState === "failed" ? RawView_module_css_default.copyButtonFailed : ""}`,
										onClick: () => {
											copySnapshot();
										},
										"data-copy-state": copyState,
										"data-copy-snapshot": "",
										children: [copyState === "copied" ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(IconCheck, { size: 13 }) : copyState === "failed" ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(IconClose, { size: 13 }) : /* @__PURE__ */ (0, react_jsx_runtime.jsx)(IconCopy, { size: 13 }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: copyLabel })]
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
										className: RawView_module_css_default.srOnly,
										role: "status",
										"aria-live": "polite",
										children: copyState === "idle" ? "" : copyLabel
									})
								]
							})]
						}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("pre", {
							className: RawView_module_css_default.pre,
							tabIndex: 0,
							"aria-label": `${t("raw.snapshot")} JSON`,
							"data-raw-json": "",
							children: snapshotPayload
						})]
					})
				]
			});
		}
		// \0dsh-css:src/client/SwarmPane.module.css.mjs
		const css = ".swarm-SwarmPane-module_root{--sw-bg:var(--dsw-alias-bg-base,#f7f7f8);--sw-card:var(--dsw-alias-bg-layer-2,#fff);--sw-card-border:var(--dsw-alias-border-l2,#0000001a);--sw-fg:var(--dsw-alias-label-primary,#1d1f21);--sw-fg-2:var(--dsw-alias-label-secondary,#3d4348);--sw-fg-muted:var(--dsw-alias-label-tertiary,#5d676f);--sw-fg-faint:var(--dsw-alias-label-caption,#9da5ab);--sw-border:var(--dsw-alias-border-l2,#0000001a);--sw-fill:color-mix(in srgb, var(--dsw-alias-label-primary,#1d1f21) 6%, transparent);--sw-field:color-mix(in srgb, var(--dsw-alias-label-primary,#1d1f21) 4%, transparent);--sw-primary:var(--dsw-alias-state-business-primary,#007acc);--sw-success:var(--dsw-alias-state-success-primary,#63984f);--sw-warning:var(--dsw-alias-state-warn-primary,#bca136);--sw-error:var(--dsw-alias-state-error-primary,#cb3d3d);--sw-font:var(--dsw-font-family,system-ui, -apple-system, \"Segoe UI\", \"PingFang SC\", \"Microsoft YaHei\", sans-serif);--sw-mono:var(--ds-font-family-code,ui-monospace, \"Cascadia Code\", \"SFMono-Regular\", Consolas, monospace);background:var(--sw-bg);height:100%;min-height:0;color:var(--sw-fg);font-family:var(--sw-font);-webkit-font-smoothing:antialiased;flex-direction:column;font-size:13px;display:flex;overflow:hidden;container:swarm/inline-size}.swarm-SwarmPane-module_root :focus-visible{outline:2px solid color-mix(in srgb, var(--sw-primary,#007acc) 70%, transparent);outline-offset:2px;border-radius:4px}.swarm-SwarmPane-module_root button{font-family:inherit}.swarm-SwarmPane-module_header{background:var(--sw-bg);flex:none;padding:12px 16px 0}.swarm-SwarmPane-module_titleRow{align-items:center;gap:7px;min-width:0;display:flex}.swarm-SwarmPane-module_titleIcon{color:var(--sw-fg-muted);flex:none;justify-content:center;align-items:center;display:inline-flex}.swarm-SwarmPane-module_title{min-width:0;color:var(--sw-fg);text-overflow:ellipsis;white-space:nowrap;flex:1;margin:0;font-size:14px;font-weight:600;line-height:20px;overflow:hidden}.swarm-SwarmPane-module_liveBadge{background:var(--sw-field);color:var(--sw-fg-muted);white-space:nowrap;border-radius:999px;flex:none;align-items:center;gap:5px;padding:2px 7px;font-size:11px;font-weight:550;line-height:16px;display:inline-flex}.swarm-SwarmPane-module_liveDot{background:var(--sw-fg-faint);border-radius:50%;width:6px;height:6px}.swarm-SwarmPane-module_liveBadge[data-state=live]{color:var(--sw-success);background:color-mix(in srgb, var(--sw-success) 11%, transparent)}.swarm-SwarmPane-module_liveBadge[data-state=live] .swarm-SwarmPane-module_liveDot{background:var(--sw-success);box-shadow:0 0 0 0 color-mix(in srgb, var(--sw-success) 45%, transparent);animation:2.4s ease-out infinite swarm-SwarmPane-module_swarm-ping}.swarm-SwarmPane-module_liveBadge[data-state=reconnecting]{color:var(--sw-warning);background:color-mix(in srgb, var(--sw-warning) 12%, transparent)}.swarm-SwarmPane-module_liveBadge[data-state=reconnecting] .swarm-SwarmPane-module_liveDot{background:var(--sw-warning)}.swarm-SwarmPane-module_liveBadge[data-state=completed] .swarm-SwarmPane-module_liveDot{background:var(--sw-success)}.swarm-SwarmPane-module_liveBadge[data-state=stopped] .swarm-SwarmPane-module_liveDot{background:var(--sw-error)}.swarm-SwarmPane-module_headerButton{width:26px;height:26px;color:var(--sw-fg-muted);cursor:pointer;background:0 0;border:none;border-radius:6px;flex:none;justify-content:center;align-items:center;display:inline-flex}.swarm-SwarmPane-module_headerButton:hover{background:var(--sw-fill);color:var(--sw-fg)}.swarm-SwarmPane-module_meta{color:var(--sw-fg-muted);font-variant-numeric:tabular-nums;white-space:nowrap;text-overflow:ellipsis;margin-top:3px;font-size:11px;line-height:16px;overflow:hidden}.swarm-SwarmPane-module_tabs{border-bottom:1px solid var(--sw-border);scrollbar-width:none;align-items:flex-end;gap:18px;margin-top:7px;display:flex;overflow:auto hidden}.swarm-SwarmPane-module_tabs::-webkit-scrollbar{display:none}.swarm-SwarmPane-module_tab{color:var(--sw-fg-muted);white-space:nowrap;cursor:pointer;background:0 0;border:none;flex:none;align-items:center;gap:5px;padding:0 0 9px;font-size:13px;font-weight:500;line-height:20px;display:inline-flex;position:relative}.swarm-SwarmPane-module_tab:hover{color:var(--sw-fg)}.swarm-SwarmPane-module_tabActive{color:var(--sw-fg);font-weight:600}.swarm-SwarmPane-module_tabActive:after{content:\"\";background:var(--sw-fg);border-radius:2px 2px 0 0;height:2px;position:absolute;bottom:-1px;left:0;right:0}.swarm-SwarmPane-module_tab:focus-visible{outline-offset:-2px}.swarm-SwarmPane-module_tabCount{color:var(--sw-fg-faint);font-variant-numeric:tabular-nums;font-size:11px;font-weight:500}.swarm-SwarmPane-module_tabActive .swarm-SwarmPane-module_tabCount{color:var(--sw-fg-muted)}.swarm-SwarmPane-module_body{flex-direction:column;flex:1;min-height:0;display:flex;position:relative}.swarm-SwarmPane-module_panel{flex-direction:column;flex:1;min-height:0;display:flex}.swarm-SwarmPane-module_viewScroll{overscroll-behavior:contain;scrollbar-gutter:stable;flex:1;min-height:0;overflow:hidden auto}.swarm-SwarmPane-module_inner{max-width:760px;margin:0 auto;padding:12px 16px 32px}.swarm-SwarmPane-module_offlineBanner{background:color-mix(in srgb, var(--sw-warning) 13%, transparent);color:var(--sw-fg-2);flex:none;justify-content:space-between;align-items:center;gap:10px;padding:6px 16px;font-size:11.5px;line-height:1.4;display:flex}.swarm-SwarmPane-module_offlineBanner button{border:1px solid color-mix(in srgb, var(--sw-warning) 45%, transparent);color:var(--sw-fg-2);cursor:pointer;background:0 0;border-radius:6px;flex:none;padding:2px 8px;font-size:11px}.swarm-SwarmPane-module_offlineBanner button:hover{background:color-mix(in srgb, var(--sw-warning) 14%, transparent)}.swarm-SwarmPane-module_stateWrap{box-sizing:border-box;justify-content:center;align-items:center;min-height:100%;padding:32px 16px;display:flex}.swarm-SwarmPane-module_stateCard{text-align:center;flex-direction:column;align-items:center;max-width:320px;display:flex}.swarm-SwarmPane-module_stateArt{background:linear-gradient(30deg, transparent 45%, color-mix(in srgb, var(--sw-fg) 5%, transparent) 45%, color-mix(in srgb, var(--sw-fg) 5%, transparent) 55%, transparent 55%) 0 0 / 22px 18px, var(--sw-field);border-radius:24px;justify-content:center;align-items:center;width:104px;height:92px;margin-bottom:10px;display:flex}.swarm-SwarmPane-module_hiveArt{justify-content:center;align-items:center;width:116px;height:100px;margin-bottom:10px;display:flex;position:relative}.swarm-SwarmPane-module_hiveHex{background:color-mix(in srgb, var(--sw-warning) 18%, var(--sw-card));clip-path:polygon(50% 0,93% 25%,93% 75%,50% 100%,7% 75%,7% 25%);border-radius:10px;width:34px;height:38px;position:absolute}.swarm-SwarmPane-module_hiveHex:first-child{top:10px;left:12px;transform:rotate(-12deg)}.swarm-SwarmPane-module_hiveHex:nth-child(2){background:color-mix(in srgb, var(--sw-primary) 13%, var(--sw-card));top:16px;right:10px;transform:rotate(10deg)}.swarm-SwarmPane-module_hiveHex:nth-child(3){background:color-mix(in srgb, var(--sw-success) 13%, var(--sw-card));bottom:4px;left:42px}.swarm-SwarmPane-module_hiveArt>span:last-child{z-index:1;position:relative}.swarm-SwarmPane-module_hiveDot{background:var(--sw-success);width:7px;height:7px;box-shadow:0 0 0 4px color-mix(in srgb, var(--sw-success) 15%, transparent);border-radius:50%;animation:2.4s ease-out infinite swarm-SwarmPane-module_swarm-ping;position:absolute;bottom:10px;right:6px}.swarm-SwarmPane-module_stateTitle{color:var(--sw-fg);margin:0;font-size:14px;font-weight:600;line-height:20px}.swarm-SwarmPane-module_stateBody{color:var(--sw-fg-muted);overflow-wrap:anywhere;margin:6px 0 12px;font-size:13px;line-height:1.55}.swarm-SwarmPane-module_watching{color:var(--sw-fg-muted);align-items:center;gap:6px;margin-bottom:12px;font-size:11.5px;display:inline-flex}.swarm-SwarmPane-module_watchingDot{background:var(--sw-fg-faint);border-radius:50%;width:6px;height:6px;animation:1.8s ease-in-out infinite swarm-SwarmPane-module_swarm-breathe}.swarm-SwarmPane-module_primaryButton,.swarm-SwarmPane-module_secondaryButton{cursor:pointer;border-radius:7px;padding:6px 12px;font-size:12.5px;font-weight:550;line-height:18px}.swarm-SwarmPane-module_primaryButton{background:var(--sw-primary);color:#fff;border:none}.swarm-SwarmPane-module_primaryButton:hover{filter:brightness(1.05)}.swarm-SwarmPane-module_secondaryButton{border:1px solid var(--sw-border);color:var(--sw-fg-2);background:0 0}.swarm-SwarmPane-module_secondaryButton:hover{background:var(--sw-fill)}.swarm-SwarmPane-module_skeletonHead{background:linear-gradient(90deg, var(--sw-fill) 25%, color-mix(in srgb, var(--sw-fg) 10%, transparent) 50%, var(--sw-fill) 75%);background-size:200% 100%;border-radius:4px;width:120px;height:10px;margin-bottom:12px;animation:1.5s linear infinite swarm-SwarmPane-module_swarm-shimmer}.swarm-SwarmPane-module_skeletonLines{flex-direction:column;gap:8px;width:220px;margin-top:12px;display:flex}.swarm-SwarmPane-module_skeletonLines span{background:linear-gradient(90deg, var(--sw-fill) 25%, color-mix(in srgb, var(--sw-fg) 10%, transparent) 50%, var(--sw-fill) 75%);background-size:200% 100%;border-radius:4px;height:10px;animation:1.5s linear infinite swarm-SwarmPane-module_swarm-shimmer}.swarm-SwarmPane-module_skeletonLines span:first-child{width:82%}.swarm-SwarmPane-module_skeletonLines span:nth-child(2){width:96%}.swarm-SwarmPane-module_skeletonLines span:nth-child(3){width:64%}@keyframes swarm-SwarmPane-module_swarm-ping{0%{box-shadow:0 0 0 0 color-mix(in srgb, currentColor 40%, transparent)}70%{box-shadow:0 0 0 5px #0000}to{box-shadow:0 0 #0000}}@keyframes swarm-SwarmPane-module_swarm-breathe{0%,to{opacity:.45}50%{opacity:1}}@keyframes swarm-SwarmPane-module_swarm-shimmer{0%{background-position:200% 0}to{background-position:-200% 0}}@container swarm (width<=430px){.swarm-SwarmPane-module_header{padding-left:12px;padding-right:12px}.swarm-SwarmPane-module_tabs{gap:16px}.swarm-SwarmPane-module_inner,.swarm-SwarmPane-module_offlineBanner{padding-left:12px;padding-right:12px}.swarm-SwarmPane-module_meta{font-size:10.5px}}@media (prefers-reduced-motion:reduce){.swarm-SwarmPane-module_liveBadge[data-state=live] .swarm-SwarmPane-module_liveDot,.swarm-SwarmPane-module_hiveDot,.swarm-SwarmPane-module_watchingDot,.swarm-SwarmPane-module_skeletonHead,.swarm-SwarmPane-module_skeletonLines span{animation:none}}";
		const tagId = "dsh-agyswarmplus/SwarmPane.module.css";
		if (typeof document !== "undefined") {
			const selector = "style[data-plugin-css=" + JSON.stringify(tagId) + "]";
			let tag = document.querySelector(selector);
			if (tag === null) {
				tag = document.createElement("style");
				tag.dataset.plugin = "dsh-agyswarmplus";
				tag.dataset.pluginCss = tagId;
				document.head.appendChild(tag);
			}
			if (tag.textContent !== css) tag.textContent = css;
		}
		var SwarmPane_module_css_default = {
			"body": "swarm-SwarmPane-module_body",
			"header": "swarm-SwarmPane-module_header",
			"headerButton": "swarm-SwarmPane-module_headerButton",
			"hiveArt": "swarm-SwarmPane-module_hiveArt",
			"hiveDot": "swarm-SwarmPane-module_hiveDot",
			"hiveHex": "swarm-SwarmPane-module_hiveHex",
			"inner": "swarm-SwarmPane-module_inner",
			"liveBadge": "swarm-SwarmPane-module_liveBadge",
			"liveDot": "swarm-SwarmPane-module_liveDot",
			"meta": "swarm-SwarmPane-module_meta",
			"offlineBanner": "swarm-SwarmPane-module_offlineBanner",
			"panel": "swarm-SwarmPane-module_panel",
			"primaryButton": "swarm-SwarmPane-module_primaryButton",
			"root": "swarm-SwarmPane-module_root",
			"secondaryButton": "swarm-SwarmPane-module_secondaryButton",
			"skeletonHead": "swarm-SwarmPane-module_skeletonHead",
			"skeletonLines": "swarm-SwarmPane-module_skeletonLines",
			"stateArt": "swarm-SwarmPane-module_stateArt",
			"stateBody": "swarm-SwarmPane-module_stateBody",
			"stateCard": "swarm-SwarmPane-module_stateCard",
			"stateTitle": "swarm-SwarmPane-module_stateTitle",
			"stateWrap": "swarm-SwarmPane-module_stateWrap",
			"swarm-breathe": "swarm-SwarmPane-module_swarm-breathe",
			"swarm-ping": "swarm-SwarmPane-module_swarm-ping",
			"swarm-shimmer": "swarm-SwarmPane-module_swarm-shimmer",
			"tab": "swarm-SwarmPane-module_tab",
			"tabActive": "swarm-SwarmPane-module_tabActive",
			"tabCount": "swarm-SwarmPane-module_tabCount",
			"tabs": "swarm-SwarmPane-module_tabs",
			"title": "swarm-SwarmPane-module_title",
			"titleIcon": "swarm-SwarmPane-module_titleIcon",
			"titleRow": "swarm-SwarmPane-module_titleRow",
			"viewScroll": "swarm-SwarmPane-module_viewScroll",
			"watching": "swarm-SwarmPane-module_watching",
			"watchingDot": "swarm-SwarmPane-module_watchingDot"
		};
		// src/client/SwarmPane.tsx
		/**
		* Full Hive/Swarm pane rendered in the right Sidebar: header, accessible
		* underline tabs, structured Overview, Board, Members, Graph, dev Raw, and
		* per-role model Settings.
		*/
		const TAB_ORDER = [
			"overview",
			"board",
			"members",
			"graph",
			"raw",
			"settings"
		];
		function tabLabel(tab, t) {
			switch (tab) {
				case "overview": return t("overview.tab");
				case "board": return t("board.tab");
				case "members": return t("members.tab");
				case "graph": return t("graph.tab");
				case "raw": return t("raw.tab");
				case "settings": return t("settings.tab");
			}
		}
		function TeamUsage({ members, preset, locale }) {
			const zh = locale.startsWith("zh");
			const active = members.flatMap((m) => m.usage ? [m.usage] : []);
			const total = (key) => active.reduce((n, u) => n + u[key], 0);
			const input = total("input");
			const cached = total("cached");
			if (!active.length && !preset) return null;
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				style: {
					fontSize: 12,
					lineHeight: 1.7,
					marginBottom: 10,
					overflowWrap: "anywhere"
				},
				children: [preset && /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("strong", { children: [
					zh ? "团队模板" : "Team preset",
					" · ",
					preset
				] }), !!active.length && /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("details", { children: [
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("summary", {
						style: { cursor: "pointer" },
						children: [
							zh ? "团队用量" : "Team usage",
							" · ",
							(input + cached + total("output")).toLocaleString(),
							" tokens"
						]
					}),
					zh ? "输入 / 缓存 / 输出" : "Input / cache / output",
					" · ",
					[
						input,
						cached,
						total("output")
					].map((n) => n.toLocaleString()).join(" / "),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("br", {}),
					total("steps"),
					zh ? " 步" : " steps",
					" · ",
					total("wakes"),
					zh ? " 次通知" : " notices",
					" · ",
					zh ? "缓存占输入" : "Cached share",
					" ",
					(cached / (input + cached || 1) * 100).toFixed(1),
					"%",
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("br", {}),
					zh ? "仅统计组队期间宿主上报的用量，分项见成员页。" : "Host-reported usage during this run. See Members for details."
				] })]
			});
		}
		/** Root Swarm pane. */
		function SwarmPane({ sessionId, state, store, t, locale, navigationRevision, initialTab, initialFocusMember, debugRequested, onOpenMember, onOpenMemberAside }) {
			const core = state.core;
			const [activeTab, setActiveTab] = (0, react.useState)(initialTab ?? "overview");
			const [focusMember, setFocusMember] = (0, react.useState)(initialFocusMember);
			const [now, setNow] = (0, react.useState)(() => Date.now());
			const tabRefs = (0, react.useRef)({});
			const lastNav = (0, react.useRef)(void 0);
			(0, react.useEffect)(() => {
				const timer = setInterval(() => {
					setNow(Date.now());
				}, 15e3);
				return () => {
					clearInterval(timer);
				};
			}, []);
			const workers = (0, react.useMemo)(() => core?.members.filter((member) => member.isCoordinator !== true) ?? [], [core]);
			const hasOverview = core !== void 0 && (core.plan.threads.length > 0 || core.plan.goal.line.trim() !== "" || core.plan.goal.title.trim() !== "" || workers.length > 0 || core.screenshots.length > 0);
			const showRaw = core?.dev !== void 0 || debugRequested;
			const visibleTabs = (0, react.useMemo)(() => TAB_ORDER.filter((tab) => {
				if (tab === "overview") return hasOverview;
				if (tab === "raw") return showRaw;
				return true;
			}), [hasOverview, showRaw]);
			(0, react.useEffect)(() => {
				if (lastNav.current === navigationRevision) return;
				lastNav.current = navigationRevision;
				if (initialFocusMember !== void 0) setFocusMember(initialFocusMember);
				if (initialTab !== void 0) {
					if (core === void 0 || visibleTabs.includes(initialTab)) setActiveTab(initialTab);
					else setActiveTab(hasOverview ? "overview" : "board");
				}
			}, [
				navigationRevision,
				initialTab,
				initialFocusMember,
				visibleTabs,
				hasOverview,
				debugRequested,
				core
			]);
			(0, react.useEffect)(() => {
				if (core === void 0) return;
				if (!visibleTabs.includes(activeTab)) setActiveTab(hasOverview ? "overview" : "board");
			}, [
				core,
				visibleTabs,
				activeTab,
				hasOverview
			]);
			const selectTab = (tab, focus = false) => {
				if (!visibleTabs.includes(tab)) return;
				setActiveTab(tab);
				if (focus) tabRefs.current[tab]?.focus();
			};
			const onTabKeyDown = (event, index) => {
				let next = index;
				if (event.key === "ArrowRight") next = (index + 1) % visibleTabs.length;
				else if (event.key === "ArrowLeft") next = (index - 1 + visibleTabs.length) % visibleTabs.length;
				else if (event.key === "Home") next = 0;
				else if (event.key === "End") next = visibleTabs.length - 1;
				else return;
				event.preventDefault();
				const target = visibleTabs[next];
				if (target !== void 0) selectTab(target, true);
			};
			const handleSelectMember = (name) => {
				setFocusMember(name);
				selectTab("members");
			};
			const refresh = () => {
				store.refresh();
			};
			const counts = core?.summary.counts;
			const latestAt = core === void 0 ? 0 : core.summary.latestMessageAt ?? core.summary.latestAt ?? core.updatedAt;
			const liveKind = state.offline ? "reconnecting" : core === void 0 ? "idle" : core.status === "stopped" ? "stopped" : core.status === "completed" ? "completed" : (counts?.active ?? 0) > 0 ? "live" : "idle";
			const liveLabel = liveKind === "live" ? t("state.live") : liveKind === "reconnecting" ? t("state.reconnecting") : liveKind === "stopped" ? t("state.stopped") : liveKind === "completed" ? t("state.completed") : t("state.idle");
			const headerTitle = core?.title !== void 0 && core.title.trim() !== "" ? core.title : t("app.name");
			if (core === void 0) {
				let body;
				if (state.phase === "forbidden") body = /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
					className: SwarmPane_module_css_default.stateCard,
					"data-swarm-forbidden": "",
					children: [
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
							className: SwarmPane_module_css_default.stateArt,
							"aria-hidden": "true",
							children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Bee, {
								name: "lead",
								mood: "waiting",
								width: 66,
								height: 54
							})
						}),
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)("h2", {
							className: SwarmPane_module_css_default.stateTitle,
							children: t("hive.forbiddenTitle")
						}),
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
							className: SwarmPane_module_css_default.stateBody,
							children: t("hive.forbiddenBody")
						}),
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
							type: "button",
							className: SwarmPane_module_css_default.primaryButton,
							onClick: refresh,
							children: t("hive.retry")
						})
					]
				});
				else if (state.phase === "offline") body = /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
					className: SwarmPane_module_css_default.stateCard,
					"data-swarm-offline": "",
					children: [
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
							className: SwarmPane_module_css_default.stateArt,
							"aria-hidden": "true",
							children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Bee, {
								name: "lead",
								mood: "waiting",
								width: 66,
								height: 54
							})
						}),
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)("h2", {
							className: SwarmPane_module_css_default.stateTitle,
							children: t("hive.offlineTitle")
						}),
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
							className: SwarmPane_module_css_default.stateBody,
							children: t("hive.offlineBody")
						}),
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
							type: "button",
							className: SwarmPane_module_css_default.primaryButton,
							onClick: refresh,
							children: t("hive.retry")
						})
					]
				});
				else if (state.phase === "no-swarm" || state.phase === "loading") body = /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
					className: SwarmPane_module_css_default.stateCard,
					"data-swarm-empty": state.phase === "no-swarm" ? "" : void 0,
					children: state.phase === "loading" ? /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
							className: SwarmPane_module_css_default.skeletonHead,
							"aria-hidden": "true"
						}),
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
							className: SwarmPane_module_css_default.stateTitle,
							role: "status",
							"aria-live": "polite",
							children: t("hive.loading")
						}),
						/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
							className: SwarmPane_module_css_default.skeletonLines,
							"aria-hidden": "true",
							children: [
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {}),
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {}),
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {})
							]
						})
					] }) : /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [
						/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
							className: SwarmPane_module_css_default.hiveArt,
							"aria-hidden": "true",
							children: [
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { className: SwarmPane_module_css_default.hiveHex }),
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { className: SwarmPane_module_css_default.hiveHex }),
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { className: SwarmPane_module_css_default.hiveHex }),
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Bee, {
									name: "lead",
									mood: "waiting",
									width: 66,
									height: 54
								}),
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { className: SwarmPane_module_css_default.hiveDot })
							]
						}),
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)("h2", {
							className: SwarmPane_module_css_default.stateTitle,
							children: t("hive.noSwarmTitle")
						}),
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
							className: SwarmPane_module_css_default.stateBody,
							children: t("hive.noSwarmBody")
						}),
						/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
							className: SwarmPane_module_css_default.watching,
							children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
								className: SwarmPane_module_css_default.watchingDot,
								"aria-hidden": "true"
							}), t("hive.noSwarmHint")]
						}),
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
							type: "button",
							className: SwarmPane_module_css_default.secondaryButton,
							onClick: refresh,
							children: t("action.refresh")
						})
					] })
				});
				else body = /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
					className: SwarmPane_module_css_default.stateCard,
					children: [
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)("h2", {
							className: SwarmPane_module_css_default.stateTitle,
							children: t("hive.empty")
						}),
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
							className: SwarmPane_module_css_default.stateBody,
							children: t("hive.emptyBody")
						}),
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
							type: "button",
							className: SwarmPane_module_css_default.primaryButton,
							onClick: refresh,
							children: t("action.retry")
						})
					]
				});
				const settingsOpen = activeTab === "settings";
				return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("section", {
					className: SwarmPane_module_css_default.root,
					"data-swarm-pane": "",
					"data-swarm-phase": state.phase,
					"data-swarm-tab": settingsOpen ? "settings" : "overview",
					children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("header", {
						className: SwarmPane_module_css_default.header,
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
							className: SwarmPane_module_css_default.titleRow,
							children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
								className: SwarmPane_module_css_default.titleIcon,
								"aria-hidden": "true",
								children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(SwarmIslandIcon, { size: 16 })
							}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("h1", {
								className: SwarmPane_module_css_default.title,
								children: t("app.name")
							})]
						}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
							className: SwarmPane_module_css_default.tabs,
							role: "tablist",
							"aria-label": t("app.name"),
							children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
								type: "button",
								role: "tab",
								"aria-selected": !settingsOpen,
								tabIndex: settingsOpen ? -1 : 0,
								className: `${SwarmPane_module_css_default.tab} ${!settingsOpen ? SwarmPane_module_css_default.tabActive : ""}`,
								onClick: () => {
									setActiveTab("overview");
								},
								"data-tab": "overview",
								children: tabLabel("overview", t)
							}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
								type: "button",
								role: "tab",
								"aria-selected": settingsOpen,
								tabIndex: settingsOpen ? 0 : -1,
								className: `${SwarmPane_module_css_default.tab} ${settingsOpen ? SwarmPane_module_css_default.tabActive : ""}`,
								onClick: () => {
									setActiveTab("settings");
								},
								"data-tab": "settings",
								children: tabLabel("settings", t)
							})]
						})]
					}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
						className: SwarmPane_module_css_default.body,
						children: settingsOpen ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
							className: SwarmPane_module_css_default.viewScroll,
							children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
								className: SwarmPane_module_css_default.inner,
								children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(SettingsView, {
									sessionId,
									store,
									t,
									locale
								})
							})
						}) : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
							className: SwarmPane_module_css_default.viewScroll,
							children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
								className: SwarmPane_module_css_default.stateWrap,
								children: body
							})
						})
					})]
				});
			}
			const currentTab = visibleTabs.includes(activeTab) ? activeTab : hasOverview ? "overview" : "board";
			const tabCount = (tab) => {
				if (tab === "board") return core.head > 0 ? String(core.head) : void 0;
				if (tab === "members") return workers.length > 0 ? String(workers.length) : void 0;
			};
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("section", {
				className: SwarmPane_module_css_default.root,
				"data-swarm-pane": "",
				"data-swarm-tab": currentTab,
				"data-swarm-phase": "ready",
				"data-swarm-offline": state.offline ? "" : void 0,
				children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("header", {
					className: SwarmPane_module_css_default.header,
					children: [
						/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
							className: SwarmPane_module_css_default.titleRow,
							children: [
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
									className: SwarmPane_module_css_default.titleIcon,
									"aria-hidden": "true",
									children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(SwarmIslandIcon, { size: 16 })
								}),
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)("h1", {
									className: SwarmPane_module_css_default.title,
									title: headerTitle,
									children: headerTitle
								}),
								/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
									className: SwarmPane_module_css_default.liveBadge,
									"data-state": liveKind,
									role: "status",
									"aria-live": "polite",
									children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
										className: SwarmPane_module_css_default.liveDot,
										"aria-hidden": "true"
									}), liveLabel]
								}),
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
									type: "button",
									className: SwarmPane_module_css_default.headerButton,
									onClick: refresh,
									"aria-label": t("action.refresh"),
									title: t("action.refresh"),
									children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(IconRefresh, { size: 14 })
								})
							]
						}),
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
							className: SwarmPane_module_css_default.meta,
							children: t("hive.counts", {
								working: (counts?.working ?? 0) + (counts?.starting ?? 0),
								waiting: counts?.waiting ?? 0,
								time: latestAt > 0 ? formatClock(latestAt) : "--:--"
							})
						}),
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
							className: SwarmPane_module_css_default.tabs,
							role: "tablist",
							"aria-label": t("app.name"),
							children: visibleTabs.map((tab, index) => {
								const selected = tab === currentTab;
								return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("button", {
									ref: (element) => {
										tabRefs.current[tab] = element;
									},
									type: "button",
									role: "tab",
									id: `dsh-agyswarmplus-tab-${tab}`,
									"aria-selected": selected,
									"aria-controls": `dsh-agyswarmplus-panel-${tab}`,
									tabIndex: selected ? 0 : -1,
									className: `${SwarmPane_module_css_default.tab} ${selected ? SwarmPane_module_css_default.tabActive : ""}`,
									onClick: () => {
										selectTab(tab);
									},
									onKeyDown: (event) => {
										onTabKeyDown(event, index);
									},
									"data-tab": tab,
									children: [tabLabel(tab, t), tabCount(tab) !== void 0 && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
										className: SwarmPane_module_css_default.tabCount,
										children: tabCount(tab)
									})]
								}, tab);
							})
						})
					]
				}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
					className: SwarmPane_module_css_default.body,
					children: [state.offline && /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: SwarmPane_module_css_default.offlineBanner,
						role: "status",
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: t("hive.offlineBody") }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
							type: "button",
							onClick: refresh,
							children: t("hive.retry")
						})]
					}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
						role: "tabpanel",
						id: `dsh-agyswarmplus-panel-${currentTab}`,
						"aria-labelledby": `dsh-agyswarmplus-tab-${currentTab}`,
						className: SwarmPane_module_css_default.panel,
						children: currentTab === "board" ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(BoardView, {
							core,
							state,
							store,
							messages: state.messages,
							windowStart: state.windowStart,
							head: state.head,
							t,
							locale,
							now,
							sessionId,
							focusMember,
							onOpenMember,
							onOpenMemberAside,
							onSelectMember: handleSelectMember
						}) : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
							className: SwarmPane_module_css_default.viewScroll,
							children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
								className: SwarmPane_module_css_default.inner,
								children: [
									currentTab === "overview" && /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(TeamUsage, {
										members: core.members,
										preset: core.preset,
										locale
									}), core.tempRecords && /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("details", {
										style: {
											fontSize: 12,
											marginBottom: 10
										},
										children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("summary", { children: [
											locale.startsWith("zh") ? "临时目录登记" : "Temporary directories",
											" · ",
											core.tempRecords.length
										] }), core.tempRecords.map((r) => /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
											style: { overflowWrap: "anywhere" },
											children: [
												r.id,
												" · ",
												locale.startsWith("zh") ? {
													create: "待清理",
													clean: "已清理",
													retain: "保留",
													failed: "清理失败"
												}[r.action] : r.action,
												" · ",
												r.agent
											]
										}, r.id))]
									})] }),
									currentTab === "overview" && /* @__PURE__ */ (0, react_jsx_runtime.jsx)(OverviewView, {
										core,
										t,
										locale,
										now,
										focusMember,
										onSelectMember: handleSelectMember,
										onGoBoard: () => {
											selectTab("board");
										}
									}),
									currentTab === "members" && /* @__PURE__ */ (0, react_jsx_runtime.jsx)(MembersView, {
										control: core.viewer.kind === "root" && core.status === "active" ? (member, action, instructions) => store.control(core.swarmId, member, action, instructions) : void 0,
										members: core.members,
										viewer: core.viewer,
										rootSessionId: core.rootSessionId,
										t,
										locale,
										now,
										focusMember,
										onSelectMember: handleSelectMember,
										onOpenMember,
										onOpenMemberAside
									}),
									currentTab === "graph" && /* @__PURE__ */ (0, react_jsx_runtime.jsx)(GraphView, {
										members: core.members,
										messages: state.messages,
										head: state.head,
										windowStart: state.windowStart,
										sessionId,
										t,
										locale,
										now,
										focusMember,
										onSelectMember: handleSelectMember,
										fetchGraph: () => store.fetchGraph()
									}),
									currentTab === "raw" && /* @__PURE__ */ (0, react_jsx_runtime.jsx)(RawView, {
										t,
										locale,
										snapshot: core,
										messages: state.messages,
										hostDevMode: core.dev !== void 0
									}),
									currentTab === "settings" && /* @__PURE__ */ (0, react_jsx_runtime.jsx)(SettingsView, {
										sessionId,
										store,
										t,
										locale
									})
								]
							})
						})
					})]
				})]
			});
		}
		// src/client/SwarmTab.tsx
		/** Right-Sidebar Swarm tab body: binds session params to the shared store. */
		/** Body rendered by the right Sidebar for the `dsh-agyswarmplus/swarm` tab. */
		function SwarmTab({ sessionId, useTabInfo, t, openMain, getLocale }) {
			const { tab } = useTabInfo();
			const params = tab.navigation.params ?? {};
			const debugRequested = params.debug === true || debugFlagEnabled();
			const { state, store } = useSwarmSession(sessionId, tab.visible);
			(0, react.useEffect)(() => {
				return tab.actions.bindCommands({ refresh: () => {
					store.refresh();
				} });
			}, [tab.actions, store]);
			const openMember = (member, aside = false) => {
				if (!state.core || !member.sessionId) return;
				const parent = memberParentSessionId(state.core, member);
				if (!parent) return;
				if (!aside && openMain(parent, member.sessionId)) return;
				try {
					tab.actions.openResource(subagentChatAddress(parent, member.sessionId), { preferNewPane: true });
				} catch {}
			};
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(SwarmPane, {
				sessionId,
				state,
				store,
				t,
				locale: getLocale(),
				navigationRevision: tab.navigation.revision ?? 0,
				initialTab: params.tab,
				initialFocusMember: params.focusMember,
				debugRequested,
				onOpenMember: openMember,
				onOpenMemberAside: (member) => openMember(member, true)
			}, sessionId);
		}
		// src/client/index.ts
		/** Only the slot registry and locale service are unconditional requirements. */
		const inject = [
			"slots",
			"locale",
			"remote",
			"remote.commands"
		];
		/** Decorative 16 px glyph for the Session header island. */
		function SwarmActivityIcon() {
			return SwarmIslandIcon({ size: 16 });
		}
		/** Register the Swarm client surfaces. */
		function apply(ctx) {
			ctx.effect(() => ctx.locale.register(NS, {
				zh,
				en
			}), "dsh-agyswarmplus: dictionaries");
			const t = ctx.locale.bind(NS);
			ctx.inject(["inputTriggers"], (scope) => {
				const triggers = scope.get("inputTriggers");
				scope.effect(() => triggers.registerSource(resultSource(t)), "dsh-agyswarmplus: result references");
			});
			const openSwarm = (sessionId, params = {}) => openSwarmTab(ctx, sessionId, params);
			const commandExecutedListeners = /* @__PURE__ */ new Set();
			try {
				const disposeCommandListener = ctx.on?.("command/executed", (sessionId, name) => {
					if (typeof sessionId !== "string" || typeof name !== "string") return;
					for (const listener of [...commandExecutedListeners]) listener(sessionId, name);
				});
				ctx.effect(() => () => {
					commandExecutedListeners.clear();
					if (typeof disposeCommandListener === "function") disposeCommandListener();
				}, "dsh-agyswarmplus: mode command events");
			} catch {}
			const exitSwarm = async (sessionId) => {
				const holder = ctx;
				const execute = (holder.remote ?? holder.get("remote"))?.commands?.execute;
				if (typeof execute !== "function") return "DSH 命令服务不可用，请直接输入 /swarm off";
				try {
					const result = await execute(sessionId, "/swarm off", []);
					if (!result.ok) {
						const detail = result.error?.message ?? "command failed";
						return result.error?.code === void 0 ? detail : `${detail} (${result.error.code})`;
					}
					if (result.value === void 0) return "未知命令：/swarm off";
					if (result.value.result?.kind === "error") return result.value.result.text ?? "退出 Swarm 模式失败";
					return null;
				} catch (error) {
					return error instanceof Error ? error.message : String(error);
				}
			};
			ctx.slots.inject("conversation.input.left", () => ctx.slots.register({
				name: "conversation.input.left",
				id: "swarm-mode",
				order: 20,
				locale: NS,
				inject: (sessionId) => ({
					exitSwarm: () => exitSwarm(sessionId),
					subscribeCommandExecuted: (listener) => {
						const handler = (sid) => {
							if (sid === sessionId) listener();
						};
						commandExecutedListeners.add(handler);
						return () => {
							commandExecutedListeners.delete(handler);
						};
					}
				})
			}, SwarmModeIndicator));
			ctx.inject(["sessionPanelActivities", "slots"], (scope) => {
				scope.effect(() => scope.sessionPanelActivities.register({
					id: "swarm",
					order: 210,
					showOnIsland: true,
					title: () => t("section.activity"),
					observe: (sessionId) => createSwarmObservation({
						sessionId,
						t: () => t,
						localeRevision: () => ctx.locale.getSnapshot().revision,
						subscribeLocale: (listener) => ctx.locale.subscribe(listener),
						openMember: (name) => {
							openSwarm(sessionId, {
								tab: "members",
								focusMember: name
							});
						}
					})
				}), "dsh-agyswarmplus: session panel activity");
				scope.effect(() => scope.slots.inject("conversation.session.panel.activity.icon", () => scope.slots.register({
					name: "conversation.session.panel.activity.icon",
					key: "swarm"
				}, SwarmActivityIcon)), "dsh-agyswarmplus: session island icon");
				scope.effect(() => scope.slots.inject("conversation.session.panel.section", () => scope.slots.register({
					name: "conversation.session.panel.section",
					id: "swarm-hive",
					order: 205,
					label: () => t("section.launcher"),
					locale: NS,
					inject: (sessionId) => ({
						openSwarm: (params) => openSwarm(sessionId, params),
						getLocale: () => ctx.locale.getSnapshot().active
					})
				}, SwarmLauncher)), "dsh-agyswarmplus: launcher section");
			});
			ctx.inject([
				"sidebarRight",
				"sidebarRightTabs",
				"slots"
			], (scope) => {
				scope.effect(() => scope.sidebarRightTabs.register({
					id: SWARM_TAB_ID,
					kind: SWARM_TAB_KIND,
					priority: "builtin",
					keepMounted: true,
					title: () => t("tab.title")
				}), "dsh-agyswarmplus: sidebar tab type");
				scope.effect(() => scope.slots.inject("sidebar.right.pane.tab", () => scope.slots.register({
					name: "sidebar.right.pane.tab",
					key: SWARM_TAB_ID,
					locale: NS,
					inject: () => ({
						openMain: (parentSessionId, childSessionId) => openMemberConversation(ctx, parentSessionId, childSessionId),
						getLocale: () => ctx.locale.getSnapshot().active
					})
				}, SwarmTab)), "dsh-agyswarmplus: sidebar tab body");
			});
		}
		exports.apply = apply;
		exports.inject = inject;
		return module.exports;
	}
});

//# sourceMappingURL=client.js.map