/**
 * dsh-agy-mode — client half (browser bundle, served through `dsh.client`).
 *
 * Registers one entry in `conversation.input.left` — the compact controls at the
 * left of the composer tool row, immediately after the permission chip. The
 * entry is a small AGY switch plus a caret; the caret opens a panel with the
 * mode switch, the agy model, the reasoning effort and the plan quota.
 *
 * Everything here follows the shipped composer chip's measurements (28px high,
 * 13px/500 label, `--dsw-radius-sm`, `--dsw-alias-*` colours) so the control
 * looks like a native sibling of "full access" rather than a plugin bolted on.
 * Colours are read through theme tokens; the panel is portalled to the document
 * body because the docked composer clips fixed layers inside it.
 *
 * Data arrives over Connection's authenticated channel `/api` under the
 * `agy-mode` namespace, owned by the host half in index.js.
 */
(function () {
	// The factory id MUST equal the package id: the module system resolves a
	// graph row's factory by its row id, and a mismatch looks like a bundle that
	// "loaded without registering".
	window.__ModuleLoader__.load({
		id: 'dsh-agy-mode',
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

			/** Bilingual dictionaries; `locale` picks one at call time. */
			var DICT = {
				zh: {
					on: 'AGY',
					switchOn: 'AGY 模式已开启',
					switchOff: 'AGY 模式已关闭',
					openMenu: 'AGY 设置',
					title: 'AGY 模式',
					toggleRow: '调用 AGY CLI',
					toggleHint: '开启后：先把需求总结成任务说明，再交给 agy 执行。对所有会话生效。',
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
					quotaReset: '重置',
					unknown: '未知',
					cli: 'agy CLI',
					cliMissing: '未找到，请在插件配置里设置 executablePath',
					cliOnPath: 'PATH 中解析',
					error: '出错了',
					retry: '重试',
					note: '开启后每轮会多一次 agy 调用，消耗 agy 侧额度。',
				},
				en: {
					on: 'AGY',
					switchOn: 'AGY mode is on',
					switchOff: 'AGY mode is off',
					openMenu: 'AGY settings',
					title: 'AGY mode',
					toggleRow: 'Call the AGY CLI',
					toggleHint: 'When on, each request is summarized into a task brief and handed to agy. Applies to every session.',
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
					quotaReset: 'resets',
					unknown: 'unknown',
					cli: 'agy CLI',
					cliMissing: 'not found — set executablePath in the plugin config',
					cliOnPath: 'resolved from PATH',
					error: 'Error',
					retry: 'Retry',
					note: 'Each turn adds one agy run and spends agy-side quota.',
				},
			};

			/** Shared type ramp, mirroring the shipped composer chips. */
			var T = {
				font: 'var(--dsw-font-family, inherit)',
				label: 'var(--dsw-alias-label-primary, inherit)',
				secondary: 'var(--dsw-alias-label-secondary, rgba(0, 0, 0, 0.62))',
				caption: 'var(--dsw-alias-label-caption, rgba(0, 0, 0, 0.45))',
				brand: 'var(--dsw-alias-brand-primary, #2a6df5)',
				error: 'var(--dsw-alias-state-error-primary, #d93025)',
				success: 'var(--dsw-alias-state-success-primary, #188038)',
				warn: 'var(--dsw-alias-state-warn-primary, #b06000)',
				idle: 'var(--dsw-alias-state-idle-primary, rgba(0, 0, 0, 0.35))',
				border: 'var(--dsw-alias-border-l1, rgba(0, 0, 0, 0.08))',
				divider: 'var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.1))',
				hover: 'var(--dsw-alias-interactive-bg-hover, rgba(0, 0, 0, 0.06))',
				selected: 'var(--dsw-alias-interactive-bg-active, rgba(0, 0, 0, 0.08))',
				overlay: 'var(--dsw-alias-bg-overlay, var(--dsw-alias-bg-layer-1, #fff))',
				shadow: 'var(--dsw-elevation-panel, 0 8px 24px rgba(0, 0, 0, 0.16))',
				radius: 'var(--dsw-radius-sm, 6px)',
			};

			/** Chip button: the same box as the permission trigger next to it. */
			function chipStyle(extra) {
				var base = {
					display: 'inline-flex',
					alignItems: 'center',
					gap: '4px',
					height: '28px',
					padding: '0 4px 0 8px',
					border: 'none',
					borderRadius: T.radius,
					outline: 'none',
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

			/** Render an epoch/ISO instant the user's locale understands. */
			function formatMoment(value) {
				if (!value) return '';
				var date = typeof value === 'number' ? new Date(value) : new Date(String(value));
				if (Number.isNaN(date.getTime())) return '';
				try {
					return date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
				} catch (error) {
					return date.toISOString();
				}
			}

			var ICON = {
				delegate: 'M3.2 2.1h4.4c.5 0 .9.4.9.9v4.4c0 .5-.4.9-.9.9H4.9l2.6 2.6a.75.75 0 0 1-1.06 1.06L3.8 9.3v2.7c0 .5-.4.9-.9.9H2.1',
				chevron: 'M3.4 5.6 6 8.2l2.6-2.6',
				check: 'M3 6.4 5.1 8.5 9 4.3',
			};

			/** One 14px glyph drawn with currentColor. */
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
			 * Apply the plugin: register the composer control.
			 * @param {object} ctx - client plugin context.
			 */
			function apply(ctx) {
				var locale = ctx.get('locale');
				var t = function (key) {
					var dict = (typeof navigator !== 'undefined' && String(navigator.language || '').toLowerCase().indexOf('zh') === 0)
						? DICT.zh
						: DICT.en;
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

				/** One RPC call to the host half. */
				function rpc(endpoint, payload) {
					return ctx.connection.rpc.call(CHANNEL, RPC_NAMESPACE + '/' + endpoint, payload);
				}

				/**
				 * The composer control: a switch chip plus its portalled panel.
				 * @returns {object|null} the rendered control.
				 */
				function AgyControl() {
					var stateHook = React.useState(null);
					var view = stateHook[0];
					var setView = stateHook[1];

					var errorHook = React.useState('');
					var errorText = errorHook[0];
					var setError = errorHook[1];

					var openHook = React.useState(false);
					var open = openHook[0];
					var setOpen = openHook[1];

					var busyHook = React.useState(false);
					var busy = busyHook[0];
					var setBusy = busyHook[1];

					var snapshotHook = React.useState({ status: 'idle', value: null, error: '' });
					var snapshot = snapshotHook[0];
					var setSnapshot = snapshotHook[1];

					var anchorHook = React.useState(null);
					var anchor = anchorHook[0];
					var setAnchor = anchorHook[1];

					var chipRef = React.useRef(null);
					var panelRef = React.useRef(null);
					var alive = React.useRef(true);

					// Load the mode state once; it is process-wide and cheap.
					React.useEffect(function () {
						alive.current = true;
						rpc('state', null)
							.then(function (result) {
								if (!alive.current) return;
								if (result && result.ok === true) {
									setView(result.value);
								} else {
									setError((result && result.error && result.error.message) || t('error'));
								}
							})
							.catch(function (error) {
								if (!alive.current) return;
								setError(String((error && error.message) || error));
							});
						return function () { alive.current = false; };
					}, []);

					// The panel reads models and quota only while it is open.
					var loadSnapshot = React.useCallback(function (refresh) {
						setSnapshot({ status: 'loading', value: snapshot.value, error: '' });
						rpc('snapshot', { refresh: refresh === true })
							.then(function (result) {
								if (!alive.current) return;
								if (result && result.ok === true) {
									setView({
										enabled: result.value.enabled,
										model: result.value.model,
										effort: result.value.effort,
										efforts: result.value.efforts,
										autoApprove: result.value.autoApprove,
										promptTimeoutSeconds: result.value.promptTimeoutSeconds,
										cli: result.value.cli,
									});
									setSnapshot({ status: 'ready', value: result.value, error: '' });
								} else {
									setSnapshot({
										status: 'error',
										value: snapshot.value,
										error: (result && result.error && result.error.message) || t('error'),
									});
								}
							})
							.catch(function (error) {
								if (!alive.current) return;
								setSnapshot({ status: 'error', value: snapshot.value, error: String((error && error.message) || error) });
							});
					}, [snapshot.value]);

					React.useEffect(function () {
						if (!open) return undefined;
						loadSnapshot(false);
						return undefined;
					}, [open]);

					// Anchor the portal above the chip and keep it there.
					React.useEffect(function () {
						if (!open) return undefined;
						var place = function () {
							var node = chipRef.current;
							if (!node) return;
							var rect = node.getBoundingClientRect();
							setAnchor({ left: rect.left, bottom: window.innerHeight - rect.top + 8 });
						};
						place();
						window.addEventListener('resize', place);
						window.addEventListener('scroll', place, true);
						return function () {
							window.removeEventListener('resize', place);
							window.removeEventListener('scroll', place, true);
						};
					}, [open]);

					// Outside click and Escape close the panel.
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
							if (event.key === 'Escape') {
								event.stopPropagation();
								setOpen(false);
							}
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
						setError('');
						return rpc('set', patch)
							.then(function (result) {
								if (!alive.current) return;
								if (result && result.ok === true) {
									setView(result.value);
								} else {
									setError((result && result.error && result.error.message) || t('error'));
								}
							})
							.catch(function (error) {
								if (!alive.current) return;
								setError(String((error && error.message) || error));
							})
							.then(function () {
								if (alive.current) setBusy(false);
							});
					};

					/** Keep the editor focused while clicking composer chrome. */
					var keepFocus = function (event) { event.preventDefault(); };

					var enabled = view !== null && view.enabled === true;
					var statusLabel = enabled ? t('switchOn') : t('switchOff');

					var chip = h(
						'button',
						{
							type: 'button',
							role: 'switch',
							'aria-checked': enabled ? 'true' : 'false',
							'aria-label': statusLabel,
							title: statusLabel + ' — ' + t('openMenu'),
							disabled: view === null || busy,
							style: chipStyle({
								color: enabled ? T.brand : T.secondary,
								background: enabled ? T.hover : 'transparent',
							}),
							onMouseDown: keepFocus,
							onClick: function () {
								if (view === null) return;
								void mutate({ enabled: !enabled });
							},
						},
						glyph(ICON.delegate, 14, 1.3),
						h('span', null, t('on')),
						h('span', {
							style: {
								width: '6px',
								height: '6px',
								borderRadius: '50%',
								background: enabled ? T.brand : T.idle,
								marginLeft: '1px',
							},
						}),
					);

					var caret = h(
						'button',
						{
							type: 'button',
							'aria-label': t('openMenu'),
							'aria-haspopup': 'dialog',
							'aria-expanded': open ? 'true' : 'false',
							title: t('openMenu'),
							disabled: view === null,
							style: chipStyle({
								width: '22px',
								height: '28px',
								justifyContent: 'center',
								padding: '0',
								color: T.caption,
								background: open ? T.hover : 'transparent',
							}),
							onMouseDown: keepFocus,
							onClick: function () { setOpen(!open); },
						},
						glyph(ICON.chevron, 12, 1.4),
					);

					var panel = null;
					if (open && anchor !== null) {
						panel = ReactDOM.createPortal(
							h(
								'div',
								{
									ref: panelRef,
									role: 'dialog',
									'aria-label': t('title'),
									style: {
										position: 'fixed',
										left: Math.max(8, Math.min(anchor.left, (window.innerWidth || 720) - 348)) + 'px',
										bottom: anchor.bottom + 'px',
										zIndex: 70,
										width: '340px',
										maxWidth: 'calc(100vw - 16px)',
										maxHeight: '70vh',
										overflowY: 'auto',
										padding: '10px 12px 12px',
										borderRadius: '12px',
										border: '1px solid ' + T.divider,
										background: T.overlay,
										boxShadow: T.shadow,
										color: T.label,
										fontFamily: T.font,
										fontSize: '12px',
										lineHeight: '1.45',
										textAlign: 'left',
										whiteSpace: 'normal',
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
									marginBottom: '4px',
									color: T.secondary,
									fontSize: '11px',
									fontWeight: 600,
									letterSpacing: '0.02em',
								},
							},
							h('span', null, label),
							control || null,
						);
					}

					/** One selectable row used by both pickers. */
					function optionRow(key, label, detail, selected, onPick) {
						return h(
							'button',
							{
								key: key,
								type: 'button',
								role: 'menuitemradio',
								'aria-checked': selected ? 'true' : 'false',
								disabled: busy,
								title: detail || label,
								onMouseDown: keepFocus,
								onClick: onPick,
								style: {
									display: 'flex',
									alignItems: 'center',
									gap: '6px',
									width: '100%',
									padding: '4px 6px',
									border: 'none',
									borderRadius: T.radius,
									background: selected ? T.selected : 'transparent',
									color: selected ? T.label : T.secondary,
									fontFamily: T.font,
									fontSize: '12px',
									fontWeight: selected ? 600 : 400,
									textAlign: 'left',
									cursor: 'pointer',
								},
								onMouseEnter: function (event) {
									if (!selected) event.currentTarget.style.background = T.hover;
								},
								onMouseLeave: function (event) {
									if (!selected) event.currentTarget.style.background = 'transparent';
								},
							},
							h('span', { style: { width: '12px', flex: '0 0 auto', color: T.brand } },
								selected ? glyph(ICON.check, 12, 1.6) : null),
							h('span', { style: { flex: '1 1 auto', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' } }, label),
							detail
								? h('span', { style: { flex: '0 0 auto', color: T.caption, fontSize: '11px' } }, detail)
								: null,
						);
					}

					/** The small on/off track used by the panel's switch row. */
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
									borderRadius: '999px',
									background: isOn ? T.brand : T.hover,
									transition: 'background 120ms ease',
								},
							},
							h('span', {
								style: {
									position: 'absolute',
									top: '2px',
									left: isOn ? '14px' : '2px',
									width: '12px',
									height: '12px',
									borderRadius: '50%',
									background: 'var(--dsw-alias-bg-base, #fff)',
									transition: 'left 120ms ease',
								},
							}),
						);
					}

					/** Panel body. */
					function renderPanel() {
						var snap = snapshot.value || {};
						var models = snap.models || { items: [], error: '' };
						var usage = snap.usage || { items: [], error: '' };
						var efforts = (view && view.efforts) || ['low', 'medium', 'high', 'xhigh', 'max'];

						var header = h(
							'div',
							{ style: { display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: '8px' } },
							h('div', { style: { fontWeight: 600, fontSize: '13px' } }, t('title')),
							h('div', { style: { color: enabled ? T.brand : T.caption } }, statusLabel),
						);

						var toggleRow = h(
							'button',
							{
								type: 'button',
								role: 'switch',
								'aria-checked': enabled ? 'true' : 'false',
								disabled: busy,
								onMouseDown: keepFocus,
								onClick: function () { void mutate({ enabled: !enabled }); },
								style: {
									display: 'flex',
									alignItems: 'center',
									gap: '10px',
									width: '100%',
									marginTop: '8px',
									padding: '8px',
									border: '1px solid ' + T.border,
									borderRadius: '8px',
									background: 'transparent',
									color: T.label,
									fontFamily: T.font,
									fontSize: '12px',
									textAlign: 'left',
									cursor: 'pointer',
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

						var modelRows = [];
						modelRows.push(optionRow(
							'default',
							t('modelDefault'),
							'',
							(view && view.model) === '',
							function () { void mutate({ model: '' }); },
						));
						(models.items || []).forEach(function (item) {
							modelRows.push(optionRow(
								item.id,
								item.label || item.id,
								item.id,
								view && view.model === item.id,
								function () { void mutate({ model: item.id }); },
							));
						});

						var modelBlock = models.items && models.items.length > 0
							? h('div', { role: 'menu' }, modelRows)
							: h(
								'div',
								{ style: { color: models.error ? T.error : T.secondary, padding: '2px 6px' } },
								snapshot.status === 'loading' && !models.items.length
									? t('modelLoading')
									: (models.error || t('modelEmpty')),
								models.error
									? h(
										'button',
										{
											type: 'button',
											onMouseDown: keepFocus,
											onClick: function () { loadSnapshot(true); },
											style: {
												marginLeft: '6px',
												border: 'none',
												background: 'transparent',
												color: T.brand,
												font: 'inherit',
												cursor: 'pointer',
												textDecoration: 'underline',
											},
										},
										t('retry'),
									)
									: null,
							);

						var effortChips = h(
							'div',
							{ role: 'radiogroup', 'aria-label': t('effort'), style: { display: 'flex', flexWrap: 'wrap', gap: '4px' } },
							[['', t('effortDefault')]].concat(efforts.map(function (effort) { return [effort, effort]; }))
								.map(function (pair) {
									var value = pair[0];
									var label = pair[1];
									var selected = (view && view.effort) === value;
									return h(
										'button',
										{
											key: 'effort-' + (value || 'default'),
											type: 'button',
											role: 'radio',
											'aria-checked': selected ? 'true' : 'false',
											disabled: busy,
											onMouseDown: keepFocus,
											onClick: function () { void mutate({ effort: value }); },
											style: {
												border: '1px solid ' + (selected ? T.brand : T.border),
												borderRadius: '999px',
												padding: '2px 8px',
												background: selected ? T.hover : 'transparent',
												color: selected ? T.brand : T.secondary,
												fontFamily: T.font,
												fontSize: '11px',
												fontWeight: selected ? 600 : 400,
												cursor: 'pointer',
											},
										},
										label,
									);
								}),
						);

						var quotaRows = (usage.items || []).map(function (row, index) {
							return h(
								'div',
								{
									key: 'usage-' + index,
									style: { display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: '8px', padding: '2px 0' },
								},
								h(
									'span',
									{ style: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' } },
									h('span', { style: { color: T.label } }, row.group),
									row.label ? h('span', { style: { color: T.secondary } }, ' · ' + row.label) : null,
								),
								h(
									'span',
									{ style: { flex: '0 0 auto', fontVariantNumeric: 'tabular-nums', color: percentColor(row.percent), fontWeight: 600 } },
									Number.isFinite(row.percent) ? row.percent + '%' : '—',
									row.resetsAt
										? h(
											'span',
											{ style: { color: T.caption, fontWeight: 400, marginLeft: '6px' } },
											formatMoment(row.resetsAt) + ' ' + t('quotaReset'),
										)
										: null,
								),
							);
						});

						var quotaBlock = quotaRows.length > 0
							? h('div', null, quotaRows)
							: h(
								'div',
								{ style: { color: usage.error ? T.error : T.secondary, padding: '2px 0' } },
								snapshot.status === 'loading' && !quotaRows.length ? t('quotaLoading') : (usage.error || t('quotaEmpty')),
							);

						var cli = (view && view.cli) || {};
						var cliText = cli.found === false
							? t('cliMissing')
							: (cli.usesPath ? t('cliOnPath') : (cli.path || ''));

						return [
							header,
							errorText ? h('div', { role: 'alert', style: { color: T.error, marginTop: '6px' } }, errorText) : null,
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
										disabled: snapshot.status === 'loading',
										onMouseDown: keepFocus,
										onClick: function () { loadSnapshot(true); },
										style: {
											border: 'none',
											background: 'transparent',
											color: T.brand,
											font: 'inherit',
											fontWeight: 600,
											cursor: 'pointer',
										},
									},
									t('quotaRefresh'),
								),
							),
							quotaBlock,
							h(
								'div',
								{
									style: {
										marginTop: '10px',
										paddingTop: '8px',
										borderTop: '1px solid ' + T.border,
										color: T.caption,
										display: 'flex',
										justifyContent: 'space-between',
										gap: '8px',
									},
								},
								h('span', { style: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' } },
									t('cli') + ': ' + cliText),
								h('span', { style: { flex: '0 0 auto' } }, t('note')),
							),
						];
					}

					return h(
						'span',
						{
							ref: chipRef,
							style: { display: 'inline-flex', alignItems: 'center' },
						},
						chip,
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
						function () {
							return h(AgyControl, null);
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
