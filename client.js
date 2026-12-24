/**
 * dsh-agy-mode — client half (browser bundle, served through `dsh.client`).
 *
 * Registers one entry in `conversation.input.left` — the compact controls at the
 * left of the composer tool row, immediately after the permission chip. The
 * entry is an AGY switch plus a caret; the caret opens a panel with the mode
 * switch, the agy model, the reasoning effort and the plan quota.
 *
 * Everything follows the shipped composer chip's measurements (28px high,
 * 13px/500 label, `--dsw-radius-sm`, `--dsw-alias-*` colours) so the control
 * reads as a native sibling of "full access". The panel is portalled to the
 * document body because the docked composer clips overlays; it is focusable and
 * keyboard reachable, and it reports a failed host call instead of leaving a
 * dead grey chip.
 *
 * Data arrives over Connection's authenticated channel `/api` under the
 * `agy-mode` namespace, owned by the host half in index.js.
 */
(function () {
	// The factory id MUST equal the package id: the module system resolves a
	// graph row's factory by its row id, and a mismatch looks like a bundle that
	// "loaded without registering".
	window.__ModuleLoader__.load({
		id: 'dsh-agy-bridge',
		factory: function (require) {
			var module = { exports: {} };
			var exports = module.exports;
			Object.defineProperty(exports, Symbol.toStringTag, { value: 'Module' });

			var React = require('react');
			var ReactDOM = require('react-dom');
			var h = React.createElement;

			/** Connection's authenticated channel; the host half owns it. */
			var CHANNEL = '/api';

			/** Method namespace owned by this plugin under {@link CHANNEL}. */
			var RPC_NAMESPACE = 'agy-mode';

			/** Slot this plugin adds its entry to. */
			var SLOT_NAME = 'conversation.input.left';

			/** Own id inside the slot, beside the shipped entries. */
			var SLOT_ID = 'agy-mode';

			/** Client services this half needs. */
			var inject = ['slots', 'connection', 'locale'];

			/** Locale namespace for this plugin's visible copy. */
			var LOCALE_NS = 'agy-mode';

			/** Chip label collapses to icon-only when the composer row is narrow
			 *  (the shipped chips use the same 460px container breakpoint). */
			var NARROW_LABEL_CLASS = 'agy-mode-label';

			/** Scope class for focus rings, disabled styling, and spinner motion. */
			var SCOPE_CLASS = 'agy-mode-scope';

			/** Class for the independently scrollable model list. */
			var MODELS_CLASS = 'agy-mode-models';

			/** Class for the lightweight loading spinner. */
			var SPIN_CLASS = 'agy-mode-spin';

			/** Stylesheet for rules React inline styles cannot express. */
			var SHEET = [
				'@container (max-width: 460px){.' + NARROW_LABEL_CLASS + '{display:none}}',
				'.' + SCOPE_CLASS + ' button:focus-visible{position:relative;z-index:1;outline:2px solid var(--dsw-focus-ring,var(--dsw-accent,var(--dsw-alias-state-business-primary,var(--dsw-alias-brand-primary,#4c6ef5))));outline-offset:1px}',
				'.' + SCOPE_CLASS + ' button:disabled{opacity:0.5;cursor:not-allowed}',
				'.' + MODELS_CLASS + '{scrollbar-width:thin;scrollbar-color:var(--dsw-alias-border-l2,rgba(0,0,0,0.22)) transparent}',
				'.' + MODELS_CLASS + '::-webkit-scrollbar{width:5px}',
				'.' + MODELS_CLASS + '::-webkit-scrollbar-thumb{border-radius:999px;background:var(--dsw-alias-border-l2,rgba(0,0,0,0.22))}',
				'.' + MODELS_CLASS + '::-webkit-scrollbar-track{background:transparent}',
				'@keyframes ' + SPIN_CLASS + '{to{transform:rotate(360deg)}}',
				'.' + SPIN_CLASS + '{animation:' + SPIN_CLASS + ' 0.8s linear infinite}',
				'@media (prefers-reduced-motion: reduce){.' + SPIN_CLASS + '{animation:none}}',
			].join('');

			/** Bilingual dictionaries; `locale` picks one at call time. */
			var DICT = {
				zh: {
					on: 'AGY',
					title: 'AGY 模式',
					switchOn: 'AGY 模式已开启',
					switchOff: 'AGY 模式已关闭',
					openMenu: '设置',
					chipTitle: '点击开关 AGY 模式 · 点箭头打开设置（只对本会话生效）',
					toggleRow: '调用 AGY CLI',
					toggleHint: '开启后：先把需求总结成任务说明，再交给 agy 执行；只对本会话生效。',
					model: '模型',
					modelDefault: '默认（agy 决定）',
					modelLoading: '正在读取 agy models…',
					modelEmpty: '没有读到可用模型',
					effort: '思考强度',
					effortDefault: '默认',
					quota: '套餐额度',
					quotaLoading: '正在读取 agy usage…',
					quotaEmpty: '没有读到额度信息',
					quotaRefresh: '刷新',
					quotaLeftPrefix: '剩余 ',
					quotaLeftSuffix: '',
					cli: 'agy CLI',
					cliMissing: '未找到，请在插件配置里设置 executablePath',
					cliUnverified: '未验证',
					error: '连接宿主失败',
					retry: '重试',
					note: '每次多一次 agy 调用，消耗 agy 额度。',
					stateOn: '已开启',
					stateOff: '已关闭',
				},
				en: {
					on: 'AGY',
					title: 'AGY mode',
					switchOn: 'AGY mode is on',
					switchOff: 'AGY mode is off',
					openMenu: 'Settings',
					chipTitle: 'Click to toggle AGY mode · open the caret for settings (this session only)',
					toggleRow: 'Call the AGY CLI',
					toggleHint: 'When on, each request is summarized into a task brief and handed to agy. This session only.',
					model: 'Model',
					modelDefault: 'Default (agy decides)',
					modelLoading: 'Reading agy models…',
					modelEmpty: 'No models reported',
					effort: 'Reasoning effort',
					effortDefault: 'Default',
					quota: 'Plan quota',
					quotaLoading: 'Reading agy usage…',
					quotaEmpty: 'No quota reported',
					quotaRefresh: 'Refresh',
					quotaLeftPrefix: '',
					quotaLeftSuffix: ' left',
					cli: 'agy CLI',
					cliMissing: 'not found — set executablePath in the plugin config',
					cliUnverified: 'unverified',
					error: 'Could not reach the host',
					retry: 'Retry',
					note: 'Each turn adds one agy run and spends agy quota.',
					stateOn: 'On',
					stateOff: 'Off',
				},
			};

			/** Shared palette, mirroring the shipped composer chips and menus. */
			var T = {
				font: 'var(--dsw-font-family, inherit)',
				label: 'var(--dsw-alias-label-primary, inherit)',
				secondary: 'var(--dsw-alias-label-secondary, rgba(0, 0, 0, 0.68))',
				caption: 'var(--dsw-alias-label-caption, rgba(0, 0, 0, 0.6))',
				tertiary: 'var(--dsw-alias-label-tertiary, rgba(0, 0, 0, 0.6))',
				// A real accent, not the neutral ink that `brand-primary` resolves to.
				accent: 'var(--dsw-alias-state-business-primary, var(--dsw-alias-brand-primary, #4c6ef5))',
				error: 'var(--dsw-alias-state-error-primary, #d93025)',
				success: 'var(--dsw-alias-state-success-primary, #188038)',
				warn: 'var(--dsw-alias-state-warn-primary, #b06000)',
				idle: 'var(--dsw-alias-state-idle-primary, rgba(0, 0, 0, 0.6))',
				border: 'var(--dsw-alias-border-l1, rgba(0, 0, 0, 0.1))',
				divider: 'var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.14))',
				hover: 'var(--dsw-alias-interactive-bg-hover, rgba(0, 0, 0, 0.06))',
				selected: 'var(--dsw-alias-interactive-bg-active, rgba(0, 0, 0, 0.08))',
				// The shipped menu surface is translucent on purpose; it is only
				// legible together with the menu backdrop blur, so both are applied.
				overlay: 'var(--dsw-specific-menu, var(--dsw-alias-bg-overlay, #fff))',
				shadow: 'var(--dsw-elevation-panel, 0 8px 24px rgba(0, 0, 0, 0.18))',
				blur: 'var(--dsw-menu-backdrop-filter, blur(12px) saturate(140%))',
				radius: 'var(--dsw-radius-sm, 6px)',
				radiusLg: 'var(--dsw-radius-lg, 12px)',
			};

			/** Chip button: the same box as the permission trigger next to it. */
			function chipStyle(extra) {
				var base = {
					display: 'inline-flex',
					alignItems: 'center',
					gap: '4px',
					height: '26px',
					padding: '0 6px 0 8px',
					border: 'none',
					borderRadius: T.radius,
					background: 'transparent',
					color: T.secondary,
					fontFamily: T.font,
					fontSize: '13px',
					lineHeight: '20px',
					fontWeight: 500,
					cursor: 'pointer',
					whiteSpace: 'nowrap',
				};
				if (extra) Object.keys(extra).forEach(function (key) { base[key] = extra[key]; });
				return base;
			}

			/** Map a remaining-percent value onto a status colour. */
			function percentColor(percent) {
				if (!Number.isFinite(percent)) return T.idle;
				if (percent >= 50) return T.success;
				if (percent >= 20) return T.warn;
				return T.error;
			}

			/** Render an ISO instant the user's locale understands. */
			function formatMoment(value) {
				if (!value) return '';
				var date = new Date(String(value));
				if (Number.isNaN(date.getTime())) return '';
				try {
					return date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
				} catch (error) {
					return date.toISOString();
				}
			}

			/** Compact instant for a quota row, where horizontal space is scarce. */
			function formatShortMoment(value) {
				if (!value) return '';
				var date = new Date(String(value));
				if (Number.isNaN(date.getTime())) return '';
				try {
					return date.toLocaleString(undefined, {
						month: 'short',
						day: 'numeric',
						hour: '2-digit',
						minute: '2-digit',
					});
				} catch (error) {
					return formatMoment(value);
				}
			}

			var ICON = {
				chevron: 'M3.4 5.6 6 8.2l2.6-2.6',
				check: 'M3 6.4 5.1 8.5 9 4.3',
			};

			/** One small glyph drawn with currentColor. */
			function glyph(path, size, strokeWidth) {
				return h(
					'svg',
					{
						viewBox: '0 0 12 12',
						width: size,
						height: size,
						'aria-hidden': 'true',
						style: { display: 'block', flex: '0 0 auto' },
					},
					h('path', {
						d: path,
						fill: 'none',
						stroke: 'currentColor',
						strokeWidth: strokeWidth || 1.4,
						strokeLinecap: 'round',
						strokeLinejoin: 'round',
					}),
				);
			}

			/**
			 * The chip's own mark: a small terminal window with a prompt chevron.
			 * Built from separate shapes instead of one hand-written path so it
			 * stays legible at 14px, where a single complex path turns to mush.
			 *
			 * @param {number} size - rendered edge length in pixels.
			 * @returns {object} the svg element.
			 */
			function terminalGlyph(size) {
				var stroke = {
					fill: 'none',
					stroke: 'currentColor',
					strokeWidth: 1.15,
					strokeLinecap: 'round',
					strokeLinejoin: 'round',
				};
				return h(
					'svg',
					{
						viewBox: '0 0 12 12',
						width: size,
						height: size,
						'aria-hidden': 'true',
						style: { display: 'block', flex: '0 0 auto' },
					},
					h('rect', Object.assign({ x: 1.95, y: 2.7, width: 8.1, height: 6.6, rx: 1.7 }, stroke)),
					h('path', Object.assign({ d: 'M4.1 4.95 5.45 6.05 4.1 7.15' }, stroke)),
					h('path', Object.assign({ d: 'M6.5 7.5H8.15' }, stroke)),
				);
			}

			/** Subtle rotating arc shown while host state, mutation, or snapshot reads are in flight. */
			function spinnerGlyph(size) {
				return h(
					'svg',
					{
						viewBox: '0 0 12 12',
						width: size,
						height: size,
						'aria-hidden': 'true',
						className: SPIN_CLASS,
						style: { display: 'block', flex: '0 0 auto' },
					},
					h('circle', {
						cx: 6,
						cy: 6,
						r: 4.2,
						fill: 'none',
						stroke: 'currentColor',
						strokeWidth: 1.4,
						strokeOpacity: 0.25,
					}),
					h('path', {
						d: 'M6 1.8A4.2 4.2 0 0 1 10.2 6',
						fill: 'none',
						stroke: 'currentColor',
						strokeWidth: 1.4,
						strokeLinecap: 'round',
					}),
				);
			}

			/**
			 * Apply the plugin: register the composer control.
			 * @param {object} ctx - client plugin context.
			 */
			function apply(ctx) {
				var locale = ctx.get('locale');
				var t = function (key) {
					var zh = typeof navigator !== 'undefined'
						&& String(navigator.language || '').toLowerCase().indexOf('zh') === 0;
					var dict = zh ? DICT.zh : DICT.en;
					return dict[key] !== undefined ? dict[key] : key;
				};
				if (locale !== undefined) {
					try {
						locale.register(LOCALE_NS, 'zh', DICT.zh);
						locale.register(LOCALE_NS, 'en', DICT.en);
						t = locale.bind(LOCALE_NS);
					} catch (error) {
						// A duplicate namespace (hot reload) keeps the built-in fallback.
					}
				}

				// One stylesheet for rules React inline styles cannot express; removed with the plugin.
				ctx.effect(function () {
					var node = document.createElement('style');
					node.textContent = SHEET;
					document.head.appendChild(node);
					return function () { node.remove(); };
				}, 'agy-mode:sheet');

				/** One RPC call to the host half. */
				function rpc(endpoint, payload) {
					return ctx.connection.rpc.call(CHANNEL, RPC_NAMESPACE + '/' + endpoint, payload);
				}

				/**
				 * The composer control: a switch chip plus its portalled panel.
				 * @param {object} props - slot props; `sessionId` scopes the switch.
				 * @returns {object|null} the rendered control.
				 */
				function AgyControl(props) {
					var sessionId = (props && props.sessionId) || '';

					/** Call the host half with this Session's id attached. */
					var call = function (endpoint, payload) {
						return rpc(endpoint, Object.assign({ sessionId: sessionId }, payload || {}));
					};
					var viewHook = React.useState(null);
					var view = viewHook[0];
					var setView = viewHook[1];

					var errorHook = React.useState('');
					var loadError = errorHook[0];
					var setLoadError = errorHook[1];

					var openHook = React.useState(false);
					var open = openHook[0];
					var setOpen = openHook[1];

					var busyHook = React.useState(false);
					var busy = busyHook[0];
					var setBusy = busyHook[1];

					var stateLoadingHook = React.useState(true);
					var stateLoading = stateLoadingHook[0];
					var setStateLoading = stateLoadingHook[1];

					var hoverHook = React.useState('');
					var hover = hoverHook[0];
					var setHover = hoverHook[1];

					var snapshotHook = React.useState({ status: 'idle', value: null });
					var snapshot = snapshotHook[0];
					var setSnapshot = snapshotHook[1];

					var anchorHook = React.useState(null);
					var anchor = anchorHook[0];
					var setAnchor = anchorHook[1];

					var chipRef = React.useRef(null);
					var panelRef = React.useRef(null);
					var caretRef = React.useRef(null);
					var alive = React.useRef(true);

					/** Read this Session's switch state; also the retry path. */
					var loadState = React.useCallback(function () {
						setStateLoading(true);
						setLoadError('');
						call('state')
							.then(function (result) {
								if (!alive.current) return;
								if (result && result.ok === true) setView(result.value);
								else setLoadError((result && result.error && result.error.message) || t('error'));
							})
							.catch(function (error) {
								if (!alive.current) return;
								setLoadError(String((error && error.message) || error));
							})
							.then(function () {
								if (alive.current) setStateLoading(false);
							});
					}, [sessionId]);

					React.useEffect(function () {
						alive.current = true;
						loadState();
						// Warm the two slow CLI reads (agy models ~2s, agy usage ~4s)
						// while the chip is idle, so the first panel open is instant.
						// The host keeps its own cache; the answer here is not rendered.
						call('snapshot', { refresh: false }).catch(function () {});
						return function () { alive.current = false; };
					}, [loadState]);

					/** Models and quota are read only while the panel is open. */
					var loadSnapshot = React.useCallback(function (refresh) {
						setSnapshot(function (previous) { return { status: 'loading', value: previous.value }; });
						call('snapshot', { refresh: refresh === true })
							.then(function (result) {
								if (!alive.current) return;
								if (result && result.ok === true) {
									var value = result.value;
									setView({
										enabled: value.enabled,
										model: value.model,
										effort: value.effort,
										efforts: value.efforts,
										autoApprove: value.autoApprove,
										promptTimeoutSeconds: value.promptTimeoutSeconds,
										cli: value.cli,
									});
									setLoadError('');
									setSnapshot({ status: 'ready', value: value });
								} else {
									setSnapshot(function (previous) {
										return { status: 'error', value: previous.value, error: (result && result.error && result.error.message) || t('error') };
									});
								}
							})
							.catch(function (error) {
								if (!alive.current) return;
								setSnapshot(function (previous) {
									return { status: 'error', value: previous.value, error: String((error && error.message) || error) };
								});
							});
					}, []);

					React.useEffect(function () {
						if (!open) return undefined;
						loadSnapshot(false);
						return undefined;
					}, [open, loadSnapshot]);

					// Anchor the portal above the chip and keep it there; closing when
					// the composer hides its tool row (zero-size anchor) avoids a panel
					// floating over the conversation.
					React.useEffect(function () {
						if (!open) return undefined;
						var place = function () {
							var node = chipRef.current;
							if (!node) return;
							var rect = node.getBoundingClientRect();
							if (rect.width === 0 && rect.height === 0) {
								setOpen(false);
								return;
							}
							setAnchor({
								left: rect.left,
								bottom: window.innerHeight - rect.top + 8,
								maxHeight: Math.max(180, rect.top - 16),
							});
						};
						place();
						window.addEventListener('resize', place);
						window.addEventListener('scroll', place, true);
						return function () {
							window.removeEventListener('resize', place);
							window.removeEventListener('scroll', place, true);
						};
					}, [open]);

					// Move focus into the panel so its rows are keyboard reachable, and
					// hand it back to the caret when the panel closes while focused.
					React.useEffect(function () {
						if (!open || anchor === null) return undefined;
						var panel = panelRef.current;
						if (panel && !panel.contains(document.activeElement)) panel.focus({ preventScroll: true });
						return function () {
							var focused = document.activeElement;
							if (focused && focused !== document.body) return;
							if (caretRef.current) caretRef.current.focus({ preventScroll: true });
						};
					}, [open, anchor]);

					// Outside click and Escape close the panel; Escape is left alone
					// when it is not ours to consume (e.g. stopping a running turn).
					React.useEffect(function () {
						if (!open) return undefined;
						var onPointerDown = function (event) {
							var panel = panelRef.current;
							var chip = chipRef.current;
							if (panel && panel.contains(event.target)) return;
							if (chip && chip.contains(event.target)) return;
							setOpen(false);
						};
						var onKeyDown = function (event) {
							if (event.key !== 'Escape') return;
							var panel = panelRef.current;
							var chip = chipRef.current;
							var target = event.target;
							var mine = (panel && panel.contains(target)) || (chip && chip.contains(target));
							if (!mine) return;
							event.preventDefault();
							event.stopPropagation();
							// Escape returns focus to the caret; an outside click leaves focus
							// wherever the user clicked.
							closePanel();
						};
						document.addEventListener('mousedown', onPointerDown, true);
						document.addEventListener('keydown', onKeyDown, true);
						return function () {
							document.removeEventListener('mousedown', onPointerDown, true);
							document.removeEventListener('keydown', onKeyDown, true);
						};
					}, [open]);

					/** Push one mutation and adopt the returned state. */
					var mutate = function (patch) {
						setBusy(true);
						setLoadError('');
						return call('set', patch)
							.then(function (result) {
								if (!alive.current) return;
								if (result && result.ok === true) setView(result.value);
								else setLoadError((result && result.error && result.error.message) || t('error'));
							})
							.catch(function (error) {
								if (!alive.current) return;
								setLoadError(String((error && error.message) || error));
							})
							.then(function () {
								if (alive.current) setBusy(false);
							});
					};

					/** Keep the editor focused while clicking composer chrome. */
					var keepFocus = function (event) { event.preventDefault(); };

					var enabled = view !== null && view.enabled === true;
					var statusLabel = enabled ? t('switchOn') : t('switchOff');
					var initialLoading = stateLoading || (view === null && loadError === '');
					var chipDisabled = busy || initialLoading;
					var controlsDisabled = busy || stateLoading || view === null;
					var innerRadius = 'calc(' + T.radius + ' - 1px)';

					/** Close the panel and hand keyboard focus back to the caret. */
					var closePanel = function () {
						setOpen(false);
						if (caretRef.current) caretRef.current.focus({ preventScroll: true });
					};

					var chip = h(
						'button',
						{
							type: 'button',
							role: 'switch',
							'aria-checked': enabled ? 'true' : 'false',
							'aria-label': t('title'),
							title: t('chipTitle') + ' — ' + statusLabel,
							disabled: chipDisabled,
							style: chipStyle({
								borderRadius: innerRadius + ' 0 0 ' + innerRadius,
								color: loadError !== '' && view === null ? T.error : (enabled ? T.accent : T.secondary),
								background: hover === 'chip' && !chipDisabled ? T.hover : 'transparent',
								opacity: chipDisabled ? 0.5 : 1,
								cursor: chipDisabled ? 'not-allowed' : 'pointer',
							}),
							onMouseDown: keepFocus,
							onMouseEnter: function () { setHover('chip'); },
							onMouseLeave: function () { setHover(''); },
							onClick: function () {
								if (view === null) {
									setOpen(true);
									return;
								}
								void mutate({ enabled: !enabled });
							},
						},
						chipDisabled ? spinnerGlyph(14) : terminalGlyph(14),
						h('span', { className: NARROW_LABEL_CLASS }, t('on')),
						chipSwitch(enabled),
					);

					var caret = h(
						'button',
						{
							ref: caretRef,
							type: 'button',
							'aria-label': t('openMenu'),
							'aria-haspopup': 'dialog',
							'aria-expanded': open ? 'true' : 'false',
							title: t('openMenu'),
							style: chipStyle({
								width: '22px',
								height: '26px',
								justifyContent: 'center',
								padding: '0',
								borderRadius: '0 ' + innerRadius + ' ' + innerRadius + ' 0',
								color: T.caption,
								background: hover === 'caret' || open ? T.hover : 'transparent',
							}),
							onMouseDown: keepFocus,
							onMouseEnter: function () { setHover('caret'); },
							onMouseLeave: function () { setHover(''); },
							onClick: function () { setOpen(!open); },
						},
						glyph(ICON.chevron, 12, 1.4),
					);

					/** Move focus among the panel's rows with the arrow keys. */
					var onPanelKeyDown = function (event) {
						if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
						var panel = panelRef.current;
						if (!panel) return;
						var rows = Array.prototype.slice.call(
							panel.querySelectorAll('button:not([disabled])'),
						);
						if (rows.length === 0) return;
						var index = rows.indexOf(document.activeElement);
						var next = event.key === 'ArrowDown'
							? (index + 1) % rows.length
							: (index <= 0 ? rows.length - 1 : index - 1);
						event.preventDefault();
						rows[next].focus();
					};

					var panel = null;
					if (open && anchor !== null) {
						var width = 352;
						panel = ReactDOM.createPortal(
							h(
								'div',
								{
									ref: panelRef,
									className: SCOPE_CLASS,
									role: 'dialog',
									'aria-label': t('title'),
									tabIndex: -1,
									onKeyDown: onPanelKeyDown,
									style: {
										position: 'fixed',
										left: Math.max(8, Math.min(anchor.left, (window.innerWidth || 720) - width - 16)) + 'px',
										bottom: anchor.bottom + 'px',
										zIndex: 1100,
										width: width + 'px',
										maxWidth: 'calc(100vw - 16px)',
										overflowY: 'auto',
										padding: '12px 14px 14px',
										borderRadius: T.radiusLg,
										border: '1px solid ' + T.border,
										background: T.overlay,
										backdropFilter: T.blur,
										WebkitBackdropFilter: T.blur,
										boxShadow: T.shadow,
										color: T.label,
										fontFamily: T.font,
										fontSize: '12px',
										lineHeight: '1.45',
										textAlign: 'left',
										whiteSpace: 'normal',
										outline: 'none',
										...(anchor.maxHeight ? { maxHeight: anchor.maxHeight + 'px' } : { maxHeight: '70vh' }),
									},
								},
								renderPanel(),
							),
							document.body,
						);
					}

					/** Section heading: title plus an optional right-hand control. */
					function sectionTitle(label, control) {
						return h(
							'div',
							{
								style: {
									display: 'flex',
									alignItems: 'center',
									justifyContent: 'space-between',
									gap: '8px',
									marginTop: '10px',
									marginBottom: '2px',
									color: T.tertiary,
									fontSize: '11px',
									fontWeight: 600,
									letterSpacing: '0.02em',
								},
							},
							h('span', null, label),
							control || null,
						);
					}

					/** Shared style for inline text-action buttons ("retry", "refresh"). */
					function textActionStyle(hoverKey, isDisabled, extra) {
						var hovered = hover === hoverKey && !isDisabled;
						var base = {
							border: 'none',
							borderRadius: T.radius,
							padding: '2px 6px',
							background: hovered ? T.hover : 'transparent',
							color: T.accent,
							font: 'inherit',
							fontWeight: 600,
							textDecoration: hovered ? 'underline' : 'none',
							opacity: isDisabled ? 0.5 : 1,
							cursor: isDisabled ? 'not-allowed' : 'pointer',
						};
						if (extra) Object.keys(extra).forEach(function (key) { base[key] = extra[key]; });
						return base;
					}

					/** One selectable row used by both pickers. */
					function optionRow(key, label, detail, selected, onPick) {
						var hovered = hover === 'opt:' + key && !controlsDisabled;
						return h(
							'button',
							{
								key: key,
								type: 'button',
								role: 'menuitemradio',
								'aria-checked': selected ? 'true' : 'false',
								disabled: controlsDisabled,
								title: detail || label,
								onMouseDown: keepFocus,
								onClick: onPick,
								onMouseEnter: function () { setHover('opt:' + key); },
								onMouseLeave: function () { setHover(''); },
								style: {
									display: 'flex',
									alignItems: 'center',
									gap: '6px',
									width: '100%',
									minHeight: '30px',
									padding: '4px 8px',
									border: 'none',
									borderRadius: T.radius,
									background: selected ? T.selected : (hovered ? T.hover : 'transparent'),
									color: selected ? T.label : T.secondary,
									fontFamily: T.font,
									fontSize: '12px',
									fontWeight: selected ? 600 : 400,
									textAlign: 'left',
									opacity: controlsDisabled ? 0.5 : 1,
									cursor: controlsDisabled ? 'not-allowed' : 'pointer',
								},
							},
							h('span', { style: { width: '12px', flex: '0 0 auto', color: T.accent } },
								selected ? glyph(ICON.check, 12, 1.6) : null),
							h('span', { style: { flex: '1 1 auto', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, label),
							detail
								? h('span', {
									style: {
										flex: '0 0 auto',
										color: T.caption,
										fontSize: '11px',
										maxWidth: '46%',
										overflow: 'hidden',
										textOverflow: 'ellipsis',
										whiteSpace: 'nowrap',
									},
								}, detail)
								: null,
						);
					}

					/** The on/off track used by the panel's switch row. */
					function switchTrack(isOn) {
						return h(
							'span',
							{
								'aria-hidden': 'true',
								style: {
									position: 'relative',
									flex: '0 0 auto',
									width: '28px',
									height: '16px',
									boxSizing: 'border-box',
									borderRadius: '999px',
									border: isOn ? '1px solid transparent' : '1px solid ' + T.divider,
									background: isOn ? T.accent : 'transparent',
									transition: 'background 120ms ease, border-color 120ms ease',
								},
							},
							h('span', {
								style: {
									position: 'absolute',
									top: '1px',
									left: isOn ? '13px' : '1px',
									width: '12px',
									height: '12px',
									borderRadius: '50%',
									background: isOn ? '#fff' : T.idle,
									transition: 'left 120ms ease, background 120ms ease',
								},
							}),
						);
					}

					/**
					 * The chip's compact switch track. A bare dot after the label read
					 * as punctuation, so the state itself is drawn as a switch: filled
					 * with a right-hand knob when on, outlined with a left-hand knob
					 * when off.
					 *
					 * @param {boolean} isOn - whether AGY mode is on.
					 * @returns {object} the track element.
					 */
					function chipSwitch(isOn) {
						return h(
							'span',
							{
								'aria-hidden': 'true',
								style: {
									position: 'relative',
									flex: '0 0 auto',
									marginLeft: '2px',
									width: '20px',
									height: '12px',
									boxSizing: 'border-box',
									borderRadius: '999px',
									border: isOn ? '1px solid transparent' : '1px solid ' + T.divider,
									background: isOn ? T.accent : 'transparent',
									transition: 'background 120ms ease',
								},
							},
							h('span', {
								style: {
									position: 'absolute',
									top: '1px',
									left: isOn ? '10px' : '1px',
									width: '8px',
									height: '8px',
									borderRadius: '50%',
									background: isOn ? '#fff' : T.idle,
									transition: 'left 120ms ease',
								},
							}),
						);
					}

					/** Panel body; a Fragment keeps the array children keyless-safe. */
					function renderPanel() {
						var snap = snapshot.value || {};
						var models = Object.assign({ items: [], error: '' }, snap.models || {});
						var usage = Object.assign({ items: [], error: '' }, snap.usage || {});
						var efforts = (view && view.efforts) || ['low', 'medium', 'high', 'xhigh', 'max'];
						var modelItems = Array.isArray(models.items) ? models.items : [];
						var usageItems = Array.isArray(usage.items) ? usage.items : [];
						var loading = snapshot.status === 'loading';

						var header = h(
							'div',
							{ style: { display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: '8px' } },
							h('div', { style: { fontWeight: 600, fontSize: '13px' } }, t('title')),
							h(
								'div',
								{
									style: {
										display: 'inline-flex',
										alignItems: 'center',
										gap: '5px',
										color: enabled ? T.accent : T.caption,
										fontWeight: enabled ? 600 : 400,
									},
								},
								(busy || stateLoading) ? spinnerGlyph(11) : null,
								enabled ? t('stateOn') : t('stateOff'),
							),
						);

						var toggleRow = h(
							'button',
							{
								type: 'button',
								role: 'switch',
								'aria-checked': enabled ? 'true' : 'false',
								'aria-label': t('toggleRow'),
								disabled: controlsDisabled,
								onMouseDown: keepFocus,
								onClick: function () { void mutate({ enabled: !enabled }); },
								onMouseEnter: function () { setHover('toggle'); },
								onMouseLeave: function () { setHover(''); },
								style: {
									display: 'flex',
									alignItems: 'center',
									gap: '10px',
									width: '100%',
									marginTop: '8px',
									padding: '8px',
									border: '1px solid ' + T.border,
									borderRadius: T.radius,
									background: hover === 'toggle' && !controlsDisabled ? T.hover : 'transparent',
									color: T.label,
									fontFamily: T.font,
									fontSize: '12px',
									textAlign: 'left',
									opacity: controlsDisabled ? 0.5 : 1,
									cursor: controlsDisabled ? 'not-allowed' : 'pointer',
								},
							},
							switchTrack(enabled),
							h(
								'span',
								{ style: { flex: '1 1 auto', minWidth: 0 } },
								h('span', { style: { display: 'block', fontWeight: 600 } }, t('toggleRow')),
								h('span', { style: { display: 'block', color: T.secondary, marginTop: '2px' } }, t('toggleHint')),
							),
						);

						var modelMaxHeight = Math.max(
							96,
							Math.min(180, Math.round(((anchor && anchor.maxHeight) || 460) * 0.38)),
						);
						var modelBlock;
						if (modelItems.length > 0) {
							modelBlock = h(
								'div',
								{
									role: 'menu',
									className: MODELS_CLASS,
									style: {
										maxHeight: modelMaxHeight + 'px',
										overflowY: 'auto',
										overscrollBehavior: 'contain',
										padding: '3px',
										margin: '0 -3px',
									},
								},
								optionRow(
									'default',
									t('modelDefault'),
									'',
									(view && view.model) === '',
									function () { void mutate({ model: '' }); },
								),
								modelItems.map(function (item) {
									return optionRow(
										item.id,
										item.label || item.id,
										item.id,
										view && view.model === item.id,
										function () { void mutate({ model: item.id }); },
									);
								}),
							);
						} else {
							modelBlock = h(
								'div',
								{
									style: {
										display: loading ? 'flex' : 'block',
										alignItems: 'center',
										gap: '6px',
										color: models.error ? T.error : T.secondary,
										padding: '2px 0',
										overflowWrap: 'anywhere',
										wordBreak: 'break-word',
									},
								},
								loading ? spinnerGlyph(12) : null,
								loading ? t('modelLoading') : (models.error || t('modelEmpty')),
								!loading && models.error
									? h(
										'button',
										{
											type: 'button',
											disabled: loading,
											onMouseDown: keepFocus,
											onMouseEnter: function () { setHover('retry-model'); },
											onMouseLeave: function () { setHover(''); },
											onClick: function () { loadSnapshot(true); },
											style: textActionStyle('retry-model', loading, {
												marginLeft: '4px',
												padding: '1px 6px',
												textDecoration: 'underline',
											}),
										},
										t('retry'),
									)
									: null,
							);
						}

						var effortChips = h(
							'div',
							{ role: 'radiogroup', 'aria-label': t('effort'), style: { display: 'flex', flexWrap: 'wrap', gap: '4px' } },
							[['', t('effortDefault')]].concat(efforts.map(function (effort) { return [effort, effort]; }))
								.map(function (pair) {
									var value = pair[0];
									var label = pair[1];
									var selected = (view && view.effort) === value;
									var key = 'effort-' + (value || 'default');
									return h(
										'button',
										{
											key: key,
											type: 'button',
											role: 'radio',
											'aria-checked': selected ? 'true' : 'false',
											disabled: controlsDisabled,
											onMouseDown: keepFocus,
											onClick: function () { void mutate({ effort: value }); },
											onMouseEnter: function () { setHover('eff:' + key); },
											onMouseLeave: function () { setHover(''); },
											style: {
												border: '1px solid ' + (selected ? T.accent : T.border),
												borderRadius: '999px',
												padding: '2px 8px',
												minHeight: '24px',
												background: selected ? T.selected : (hover === 'eff:' + key && !controlsDisabled ? T.hover : 'transparent'),
												color: selected ? T.accent : T.secondary,
												fontFamily: T.font,
												fontSize: '11px',
												fontWeight: selected ? 600 : 400,
												opacity: controlsDisabled ? 0.5 : 1,
												cursor: controlsDisabled ? 'not-allowed' : 'pointer',
											},
										},
										label,
									);
								}),
						);

						var quotaRows = usageItems.map(function (row, index) {
							var percent = Number.isFinite(row.percent) ? row.percent : null;
							var color = percentColor(percent);
							var percentText = percent === null
								? '—'
								: t('quotaLeftPrefix') + percent + '%' + t('quotaLeftSuffix');
							return h(
								'div',
								{
									key: 'usage-' + index,
									style: { padding: index === 0 ? '2px 0 0' : '8px 0 0' },
								},
								// With more than one bucket the group is the only way to tell
								// them apart; a single bucket needs no label at all.
								usageItems.length > 1 && row.group
									? h('div', { style: { color: T.secondary, fontSize: '11px', marginBottom: '3px' } }, row.group)
									: null,
								h(
									'div',
									{ style: { display: 'flex', alignItems: 'center', gap: '8px' } },
									h(
										'span',
										{
											role: 'progressbar',
											'aria-label': t('quota'),
											'aria-valuemin': 0,
											'aria-valuemax': 100,
											'aria-valuenow': percent === null ? 0 : Math.round(percent),
											style: {
												position: 'relative',
												flex: '1 1 auto',
												minWidth: '40px',
												height: '5px',
												borderRadius: '999px',
												background: T.hover,
												overflow: 'hidden',
											},
										},
										h('span', {
											style: {
												position: 'absolute',
												top: '0',
												bottom: '0',
												left: '0',
												width: (percent === null ? 0 : Math.max(0, Math.min(100, percent))) + '%',
												borderRadius: '999px',
												background: color,
											},
										}),
									),
									h(
										'span',
										{
											style: {
												flex: '0 0 auto',
												fontVariantNumeric: 'tabular-nums',
												color,
												fontWeight: 600,
												whiteSpace: 'nowrap',
											},
										},
										percentText,
									),
									row.resetsAt
										? h(
											'span',
											{ style: { flex: '0 0 auto', color: T.caption, fontSize: '11px', whiteSpace: 'nowrap' } },
											formatShortMoment(row.resetsAt),
										)
										: null,
								),
							);
						});

						var quotaBlock = quotaRows.length > 0
							? h('div', null, quotaRows)
							: h(
								'div',
								{
									style: {
										display: loading ? 'flex' : 'block',
										alignItems: 'center',
										gap: '6px',
										color: usage.error ? T.error : T.secondary,
										padding: '2px 0',
										overflowWrap: 'anywhere',
										wordBreak: 'break-word',
									},
								},
								loading ? spinnerGlyph(12) : null,
								loading ? t('quotaLoading') : (usage.error || t('quotaEmpty')),
							);

						var cli = (view && view.cli) || {};
						var cliText = cli.found === false
							? t('cliMissing')
							: (cli.path || t('cliUnverified'));

						var errorRetryDisabled = loading || stateLoading;
						var errorBlock = loadError === ''
							? null
							: h(
								'div',
								{
									role: 'alert',
									style: {
										display: 'flex',
										alignItems: 'baseline',
										justifyContent: 'space-between',
										gap: '8px',
										marginTop: '8px',
										padding: '6px 8px',
										borderRadius: T.radius,
										background: 'var(--dsw-alias-bg-layer-2, rgba(0, 0, 0, 0.04))',
										color: T.error,
									},
								},
								h('span', { style: { flex: '1 1 auto', minWidth: 0, overflowWrap: 'anywhere', wordBreak: 'break-word' } }, loadError),
								h(
									'button',
									{
										type: 'button',
										disabled: errorRetryDisabled,
										onMouseDown: keepFocus,
										onMouseEnter: function () { setHover('retry-error'); },
										onMouseLeave: function () { setHover(''); },
										onClick: function () { loadState(); loadSnapshot(true); },
										style: textActionStyle('retry-error', errorRetryDisabled, { flex: '0 0 auto' }),
									},
									t('retry'),
								),
							);

						return h(
							React.Fragment,
							null,
							header,
							errorBlock,
							toggleRow,
							sectionTitle(t('model')),
							modelBlock,
							sectionTitle(t('effort')),
							effortChips,
							sectionTitle(
								t('quota'),
								h(
									'button',
									{
										type: 'button',
										disabled: loading,
										onMouseDown: keepFocus,
										onMouseEnter: function () { setHover('refresh'); },
										onMouseLeave: function () { setHover(''); },
										onClick: function () { loadSnapshot(true); },
										style: textActionStyle('refresh', loading, {
											display: 'inline-flex',
											alignItems: 'center',
											gap: '4px',
										}),
									},
									loading ? spinnerGlyph(11) : null,
									t('quotaRefresh'),
								),
							),
							quotaBlock,
							h(
								'div',
								{
									style: {
										marginTop: '12px',
										paddingTop: '10px',
										borderTop: '1px solid ' + T.border,
										color: T.caption,
										display: 'flex',
										flexDirection: 'column',
										gap: '3px',
									},
								},
								h(
									'span',
									{
										title: cliText,
										style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
									},
									t('cli') + ': ' + cliText,
								),
								h('span', null, t('note')),
							),
						);
					}

					return h(
						'span',
						{
							ref: chipRef,
							className: SCOPE_CLASS,
							style: {
								display: 'inline-flex',
								alignItems: 'center',
								height: '28px',
								boxSizing: 'border-box',
								border: '1px solid ' + (loadError !== '' && view === null ? T.error : T.divider),
								borderRadius: T.radius,
								background: 'transparent',
							},
						},
						chip,
						h('span', {
							'aria-hidden': 'true',
							style: {
								width: '1px',
								alignSelf: 'stretch',
								background: loadError !== '' && view === null ? T.error : T.divider,
								flex: '0 0 auto',
							},
						}),
						caret,
						panel,
					);
				}

				ctx.slots.inject(SLOT_NAME, function () {
					return ctx.slots.register(
						{
							name: SLOT_NAME,
							id: SLOT_ID,
							order: 10,
							label: 'AGY mode',
						},
						function (props) {
							return h(AgyControl, props);
						},
					);
				});
			}

			exports.apply = apply;
			exports.inject = inject;
			return module.exports;
		},
	});
})();
