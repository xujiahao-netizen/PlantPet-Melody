import type { ActionId } from '../core/types'

/** 细线风格 SVG 图标（全部植物 / 互动语义，不使用 emoji 代替界面） */
export const ICONS: Record<string, string> = {
  sprout: '<path d="M12 21v-8"/><path d="M12 13C12 8 8 5 3 5c0 5 4 8 9 8Z"/><path d="M12 11c0-4 3.5-6.5 8-6.5 0 4-3.5 6.5-8 6.5Z"/><path d="M8 21h8"/>',
  pet: '<path d="M12 20s-7-4.3-7-9.2A4.1 4.1 0 0 1 12 8.2a4.1 4.1 0 0 1 7 2.6C19 15.7 12 20 12 20Z"/><path d="M9.5 11.5c.6-.8 1.8-.8 2.5 0"/>',
  call: '<path d="M4 10v4h3l5 4V6l-5 4H4Z"/><path d="M15.5 9.2a4 4 0 0 1 0 5.6"/><path d="M18 6.6a8 8 0 0 1 0 10.8"/>',
  shake: '<path d="M3 11.5 6.5 8l4 2 4-2 3 3-2.5 2.5-2-1-2 2-2-2-2 2L3 11.5Z"/><path d="M13.5 13.5 16 16"/>',
  brush: '<path d="M5 19c8 0 13-5 14-14-9 1-14 6-14 14Z"/><path d="M5 19c3-5 6-8 10-10"/><path d="M19 3v3M17.5 4.5h3" opacity=".7"/>',
  snack: '<circle cx="12" cy="13" r="6.5"/><path d="M12 6.5c0-2 1.3-3.4 3.4-3.8"/><path d="M12 6.5C10.8 5 9.2 4.5 7.5 5"/><path d="M9.5 13.5c.8.8 1.8 1.2 2.8 1.2"/>',
  play: '<path d="M4 20 20 4"/><path d="M14 4h6v6"/><path d="M7.5 11.5 9 13M5.5 15.5 7 17M11 7l1.5 1.5"/>',
  rest: '<path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5Z"/><path d="M15 5.5h3M16.5 4v3" opacity=".7"/>',
  reset: '<path d="M4 4v6h6"/><path d="M4.8 10A8 8 0 1 1 6.6 17.6"/><path d="M12 8v4l3 2"/>',
  book: '<path d="M4 5.5C7 4.5 9.8 4.6 12 6.5c2.2-1.9 5-2 8-1V19c-3-1-5.8-.9-8 1-2.2-1.9-5-2-8-1V5.5Z"/><path d="M12 6.5V20"/>',
  table: '<rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><path d="M3.5 9.5h17M3.5 14.5h17M9 4.5v15M15 4.5v15"/>',
  check: '<path d="m5 12.5 4.2 4.2L19 6.8"/>',
  shield: '<path d="M12 3.5 19 6v5.4c0 4.4-2.8 7.6-7 9.1-4.2-1.5-7-4.7-7-9.1V6l7-2.5Z"/><path d="m9 12 2.2 2.2L15.2 10"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  search: '<circle cx="10.8" cy="10.8" r="6.3"/><path d="m15.5 15.5 4 4"/>',
  leaf: '<path d="M5 19c9 0 14-5 14-14-9 0-14 5-14 14Z"/><path d="M5 19c4-6 7-9 12-11"/>',
  spark: '<path d="M12 3.5 13.9 9l5.6 2-5.6 2L12 18.5 10.1 13 4.5 11l5.6-2L12 3.5Z"/>',
  eye: '<path d="M2.8 12S6.5 5.8 12 5.8 21.2 12 21.2 12 17.5 18.2 12 18.2 2.8 12 2.8 12Z"/><circle cx="12" cy="12" r="2.8"/>',
  info: '<circle cx="12" cy="12" r="8.7"/><path d="M12 11v5.5M12 7.6v.2"/>',
  arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  history: '<path d="M4 5v5h5"/><path d="M4.6 10a8 8 0 1 1 1.9 8"/><path d="M12 8v4.4l3 1.8"/>',
  compare: '<path d="M4 7h7v10H4zM13 7h7v10h-7z" opacity=".9"/><path d="M8 10.5h.01M16 13.5h.01"/>'
}

export const ACTION_ICON: Record<ActionId, string> = {
  pet: 'pet',
  call: 'call',
  shake: 'shake',
  brush: 'brush',
  snack: 'snack',
  play: 'play'
}

export function icon(name: string, cls = 'icon'): string {
  const body = ICONS[name] ?? ICONS.leaf
  return `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`
}
