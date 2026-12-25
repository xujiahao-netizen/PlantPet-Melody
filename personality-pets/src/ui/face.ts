/**
 * 面部特写镜头（表演辅助图层）
 * 3D 模型负责真实 GLB 身体姿态；这里用矢量特写把规则要求的表情放大呈现：
 * 尤其「翻白眼」必须肉眼可见：半眯眼（上眼睑压下）、眼球上翻、侧瞥、嘴角下压。
 */
import type { ReactionKind } from '../core/types'
import type { PetProfile } from '../core/types'

const EYE_L = 80
const EYE_R = 120
const EYE_Y = 90
const INK = '#40302e'

function eyeOpen(cx: number, eye: string, shift = 0, big = false): string {
  const ry = big ? 13 : 12
  return `
    <ellipse cx="${cx}" cy="${EYE_Y}" rx="11.5" ry="${ry}" fill="#fffdf9" stroke="${INK}" stroke-width="2.2"/>
    <circle cx="${cx + shift}" cy="${EYE_Y + 1}" r="${big ? 6.8 : 6.1}" fill="${eye}"/>
    <circle cx="${cx + shift - 2.4}" cy="${EYE_Y - 2}" r="2.1" fill="#ffffff"/>
    <circle cx="${cx + shift + 2.3}" cy="${EYE_Y + 3.4}" r="1.1" fill="#ffffff" opacity="0.85"/>
    <path d="M${cx - 12} ${EYE_Y - 8} Q${cx} ${EYE_Y - 15} ${cx + 12} ${EYE_Y - 8}" fill="none" stroke="${INK}" stroke-width="2.6" stroke-linecap="round"/>`
}

function eyeShutHappy(cx: number): string {
  return `<path d="M${cx - 12} ${EYE_Y + 2} Q${cx} ${EYE_Y - 9} ${cx + 12} ${EYE_Y + 2}" fill="none" stroke="${INK}" stroke-width="3.2" stroke-linecap="round"/>`
}

function eyeShutLaugh(cx: number): string {
  return `<path d="M${cx - 12} ${EYE_Y - 1} Q${cx} ${EYE_Y - 11} ${cx + 12} ${EYE_Y - 1}" fill="none" stroke="${INK}" stroke-width="3.4" stroke-linecap="round"/>`
}

function eyeWide(cx: number, eye: string, shift: number): string {
  return `
    <ellipse cx="${cx}" cy="${EYE_Y}" rx="12.5" ry="13.5" fill="#fffdf9" stroke="${INK}" stroke-width="2.2"/>
    <circle cx="${cx + shift}" cy="${EYE_Y + 1}" r="4.6" fill="${eye}"/>
    <circle cx="${cx + shift - 1.5}" cy="${EYE_Y - 0.8}" r="1.5" fill="#ffffff"/>
    <path d="M${cx - 13} ${EYE_Y - 9} Q${cx} ${EYE_Y - 16} ${cx + 13} ${EYE_Y - 9}" fill="none" stroke="${INK}" stroke-width="2.4" stroke-linecap="round"/>`
}

/** 翻白眼专用：上眼睑压到一半 → 半眯眼；虹膜被 clip 在上方 → 眼球上翻；整体右移 → 侧瞥 */
function eyeRoll(cx: number, eye: string, clipId: string): string {
  return `
    <g clip-path="url(#${clipId})">
      <ellipse cx="${cx}" cy="${EYE_Y + 2}" rx="12.5" ry="10" fill="#fffdf9"/>
      <circle cx="${cx + 3.8}" cy="${EYE_Y - 3.3}" r="5.2" fill="${eye}"/>
      <circle cx="${cx + 2.4}" cy="${EYE_Y - 4.4}" r="1.5" fill="#ffffff"/>
      <rect x="${cx - 15}" y="${EYE_Y - 12}" width="30" height="11.9" fill="#ffe8d9"/>
    </g>
    <ellipse cx="${cx}" cy="${EYE_Y + 2}" rx="12.5" ry="10" fill="none" stroke="${INK}" stroke-width="2"/>
    <path d="M${cx - 14} ${EYE_Y - 0.2} Q${cx} ${EYE_Y - 3.6} ${cx + 14} ${EYE_Y - 0.2}" fill="none" stroke="${INK}" stroke-width="3.1" stroke-linecap="round"/>
    <path d="M${cx - 13} ${EYE_Y + 8.6} Q${cx} ${EYE_Y + 12.6} ${cx + 13} ${EYE_Y + 8.6}" fill="none" stroke="${INK}" stroke-width="1.6" stroke-linecap="round" opacity="0.55"/>`
}

function eyeHalf(cx: number, eye: string, side: number): string {
  return `
    <ellipse cx="${cx}" cy="${EYE_Y + 1}" rx="11.5" ry="9.5" fill="#fffdf9" stroke="${INK}" stroke-width="2.1"/>
    <circle cx="${cx + side * 3.2}" cy="${EYE_Y + 2.6}" r="4.8" fill="${eye}"/>
    <circle cx="${cx + side * 3.2 - 1.5}" cy="${EYE_Y + 1}" r="1.4" fill="#ffffff"/>
    <path d="M${cx - 12.5} ${EYE_Y - 1} Q${cx} ${EYE_Y - 4} ${cx + 12.5} ${EYE_Y - 1}" fill="none" stroke="${INK}" stroke-width="3" stroke-linecap="round"/>`
}

function eyeDroop(cx: number, eye: string): string {
  return `
    <ellipse cx="${cx}" cy="${EYE_Y + 2}" rx="11.5" ry="9" fill="#fffdf9" stroke="${INK}" stroke-width="2.1"/>
    <circle cx="${cx}" cy="${EYE_Y + 3.6}" r="5" fill="${eye}"/>
    <circle cx="${cx - 1.6}" cy="${EYE_Y + 1.8}" r="1.6" fill="#ffffff"/>
    <path d="M${cx - 13} ${EYE_Y - 2} Q${cx - 3} ${EYE_Y - 7} ${cx + 12} ${EYE_Y - 0.5}" fill="none" stroke="${INK}" stroke-width="2.8" stroke-linecap="round"/>`
}

function brow(kind: 'flat' | 'angry' | 'worried' | 'raised' | 'sly' | 'soft', side: -1 | 1): string {
  const x = side === -1 ? EYE_L : EYE_R
  const dir = side === -1 ? 1 : -1
  switch (kind) {
    case 'angry':
      return `<path d="M${x - 12} ${EYE_Y - 19 - 2 * dir} L${x + 12} ${EYE_Y - 19 + 3 * dir}" stroke="${INK}" stroke-width="3.4" stroke-linecap="round"/>`
    case 'worried':
      return `<path d="M${x - 12} ${EYE_Y - 20 + 4 * dir} Q${x} ${EYE_Y - 25} ${x + 12} ${EYE_Y - 20 - 4 * dir}" fill="none" stroke="${INK}" stroke-width="2.6" stroke-linecap="round"/>`
    case 'raised':
      return `<path d="M${x - 11} ${EYE_Y - 21} Q${x} ${EYE_Y - 27} ${x + 11} ${EYE_Y - 21}" fill="none" stroke="${INK}" stroke-width="2.6" stroke-linecap="round"/>`
    case 'sly':
      return `<path d="M${x - 12} ${EYE_Y - 18 + 2 * dir} Q${x} ${EYE_Y - 22} ${x + 12} ${EYE_Y - 18 - 2 * dir}" fill="none" stroke="${INK}" stroke-width="3" stroke-linecap="round"/>`
    case 'soft':
      return `<path d="M${x - 11} ${EYE_Y - 19 + 2 * dir} Q${x} ${EYE_Y - 23} ${x + 11} ${EYE_Y - 19 - 2 * dir}" fill="none" stroke="${INK}" stroke-width="2.4" stroke-linecap="round"/>`
    default:
      return `<path d="M${x - 11} ${EYE_Y - 19} L${x + 11} ${EYE_Y - 19}" stroke="${INK}" stroke-width="3" stroke-linecap="round"/>`
  }
}

function mouth(kind: 'smile' | 'bigSmile' | 'flat' | 'frown' | 'pout' | 'wobble' | 'open' | 'yawn' | 'smirk' | 'smallO' | 'laugh', lip = '#b8555a'): string {
  const y = 113
  switch (kind) {
    case 'smile':
      return `<path d="M92 ${y} Q100 ${y + 7} 108 ${y}" fill="none" stroke="${lip}" stroke-width="2.8" stroke-linecap="round"/>`
    case 'bigSmile':
      return `<path d="M88 ${y - 2} Q100 ${y + 12} 112 ${y - 2}" fill="${lip}" stroke="${lip}" stroke-width="2.2" stroke-linejoin="round"/><path d="M93 ${y + 2} Q100 ${y + 6} 107 ${y + 2}" fill="#fff0ee" opacity="0.8"/>`
    case 'flat':
      return `<path d="M93 ${y + 1} L107 ${y + 1}" stroke="${lip}" stroke-width="2.8" stroke-linecap="round"/>`
    case 'frown':
      return `<path d="M91 ${y + 4} Q100 ${y - 4} 109 ${y + 4}" fill="none" stroke="${lip}" stroke-width="2.9" stroke-linecap="round"/>`
    case 'pout':
      return `<path d="M94 ${y + 3} Q100 ${y - 3} 106 ${y + 3}" fill="none" stroke="${lip}" stroke-width="2.8" stroke-linecap="round"/><path d="M97 ${y + 4} Q100 ${y + 6} 103 ${y + 4}" fill="none" stroke="${lip}" stroke-width="1.8" stroke-linecap="round" opacity="0.7"/>`
    case 'wobble':
      return `<path d="M91 ${y + 2} Q95 ${y - 3} 100 ${y + 2} Q104 ${y + 6} 109 ${y + 1}" fill="none" stroke="${lip}" stroke-width="2.8" stroke-linecap="round"/>`
    case 'open':
      return `<ellipse cx="100" cy="${y + 3}" rx="8.5" ry="7.5" fill="#b64a52" stroke="${lip}" stroke-width="2"/><ellipse cx="100" cy="${y + 6.2}" rx="5" ry="3.3" fill="#f48f96"/>`
    case 'yawn':
      return `<ellipse cx="100" cy="${y + 4}" rx="7" ry="9.5" fill="#b64a52" stroke="${lip}" stroke-width="2"/><ellipse cx="100" cy="${y + 8.2}" rx="4.2" ry="3.6" fill="#f48f96"/>`
    case 'smirk':
      return `<path d="M91 ${y + 3} Q102 ${y + 5} 110 ${y - 4}" fill="none" stroke="${lip}" stroke-width="3" stroke-linecap="round"/><path d="M105 ${y - 1} Q108 ${y + 4} 103 ${y + 3}" fill="#f48f96"/>`
    case 'smallO':
      return `<ellipse cx="100" cy="${y + 2}" rx="4.6" ry="5.4" fill="#b64a52" stroke="${lip}" stroke-width="2"/>`
    case 'laugh':
      return `<path d="M86 ${y - 3} Q100 ${y + 17} 114 ${y - 3} Z" fill="#a84149" stroke="${lip}" stroke-width="2.2" stroke-linejoin="round"/><path d="M91 ${y + 1} Q100 ${y + 7} 109 ${y + 1}" fill="#fff5f2"/><ellipse cx="100" cy="${y + 9}" rx="5.6" ry="3.4" fill="#f48f96"/>`
  }
}

function decorations(kind: ReactionKind): string {
  switch (kind) {
    case 'resist':
      return `<g class="mark mark-anger" transform="translate(148 46)"><path d="M0 -8 Q2 -2 8 0 Q2 2 0 8 Q-2 2 -8 0 Q-2 -2 0 -8Z" fill="#e05b50"/></g>
        <path d="M30 62 L42 54 M28 72 L41 70" stroke="#e05b50" stroke-width="3" stroke-linecap="round"/>`
    case 'eyeRoll':
      return `<g class="mark mark-glance" stroke="${INK}" stroke-width="2" stroke-linecap="round" opacity="0.7">
          <path d="M137 86 L146 83"/><path d="M137 92 L147 93"/>
        </g>
        <text x="150" y="56" font-size="17" font-weight="800" fill="#5a4f9c" font-family="system-ui, sans-serif" transform="rotate(8 150 56)">啧</text>`
    case 'indifferent':
      return `<g opacity="0.45" stroke="${INK}" stroke-width="2" stroke-linecap="round"><path d="M164 42 q4 4 0 8"/><path d="M171 38 q5 6 0 12"/></g>`
    case 'avoid':
      return `<g class="mark mark-sweat"><path d="M151 62 Q158 74 151 79 Q144 74 151 62Z" fill="#8ed0ef" stroke="#4d9ec4" stroke-width="1.6"/></g>
        <g class="mark mark-shake" stroke="${INK}" stroke-width="2.4" stroke-linecap="round" opacity="0.6"><path d="M35 58 q-5 4 0 8"/><path d="M28 55 q-7 7 0 14"/></g>`
    case 'anxious':
      return `<g class="mark mark-tear"><path d="M64 98 Q69 107 64 111 Q59 107 64 98Z" fill="#8ed0ef" stroke="#4d9ec4" stroke-width="1.4"/></g>
        <g class="mark mark-tear2" opacity="0.85"><path d="M134 99 Q138 106 134 109 Q130 106 134 99Z" fill="#bfe6f7" stroke="#4d9ec4" stroke-width="1.2"/></g>`
    case 'conditional':
      return `<g class="mark mark-spark" fill="#ffd15c"><path d="M36 42 l3.2 7.2 7.2 3.2 -7.2 3.2 -3.2 7.2 -3.2 -7.2 -7.2 -3.2 7.2 -3.2Z"/><path d="M156 38 l2.5 5.6 5.6 2.5 -5.6 2.5 -2.5 5.6 -2.5 -5.6 -5.6 -2.5 5.6 -2.5Z"/></g>`
    case 'tease':
      return `<g class="mark mark-spark" fill="#ffcf5a"><path d="M154 46 l2.6 6 6 2.6 -6 2.6 -2.6 6 -2.6 -6 -6 -2.6 6 -2.6Z"/></g>`
    case 'tsundere':
      return `<g opacity="0.85"><path d="M146 52 l2.2 4.8 4.8 2.2 -4.8 2.2 -2.2 4.8 -2.2 -4.8 -4.8 -2.2 4.8 -2.2Z" fill="#f2a0b4"/></g>`
    case 'tiredComply':
      return `<g fill="#7e8fb8" font-family="system-ui, sans-serif" font-weight="800" opacity="0.75"><text x="150" y="50" font-size="15">z</text><text x="161" y="40" font-size="11">z</text></g>`
    case 'tentative':
      return `<g class="mark mark-sweat"><path d="M148 64 Q154 74 148 78 Q142 74 148 64Z" fill="#bfe6f7" stroke="#6fb4d3" stroke-width="1.4"/></g>`
    case 'reluctant':
      return `<g stroke="${INK}" stroke-width="2" stroke-linecap="round" opacity="0.55"><path d="M150 58 q4 3 0 6"/><path d="M156 55 q5 5 0 10"/></g>`
    case 'closeComply':
      return `<g class="mark mark-heart" fill="#f48ca4"><path d="M144 48 c-4 -7 -14 -2 -8 5 l8 7 8 -7 c6 -7 -4 -12 -8 -5Z"/></g>`
    case 'fulfilled':
      return `<g class="mark mark-spark" fill="#ffcf5a"><path d="M36 42 l3 7 7 3 -7 3 -3 7 -3 -7 -7 -3 7 -3Z"/><path d="M156 40 l2.4 5.4 5.4 2.4 -5.4 2.4 -2.4 5.4 -2.4 -5.4 -5.4 -2.4 5.4 -2.4Z"/></g>`
    default:
      return ''
  }
}

export function faceSvg(kind: ReactionKind, profile: PetProfile): string {
  const { look, palette } = profile
  const eye = palette.eye
  let eyes = ''
  let brows = ''
  let mouthMarkup = ''
  let extra = ''

  switch (kind) {
    case 'resist':
      eyes = eyeWide(EYE_L, eye, 0).replace('rx="12.5" ry="13.5"', 'rx="12" ry="9"').replace('r="4.6"', 'r="4"')
      eyes += eyeWide(EYE_R, eye, 0).replace('rx="12.5" ry="13.5"', 'rx="12" ry="9"').replace('r="4.6"', 'r="4"')
      brows = brow('angry', -1) + brow('angry', 1)
      mouthMarkup = mouth('frown')
      extra = `<path d="M60 78 L92 85" stroke="${INK}" stroke-width="3" stroke-linecap="round"/><path d="M140 78 L108 85" stroke="${INK}" stroke-width="3" stroke-linecap="round"/>`
      break
    case 'comply':
      eyes = eyeOpen(EYE_L, eye, 0) + eyeOpen(EYE_R, eye, 0)
      brows = brow('soft', -1) + brow('soft', 1)
      mouthMarkup = mouth('smile')
      break
    case 'indifferent':
      eyes = eyeHalf(EYE_L, eye, 0) + eyeHalf(EYE_R, eye, 0)
      brows = brow('flat', -1) + brow('flat', 1)
      mouthMarkup = mouth('flat')
      break
    case 'eyeRoll':
      eyes = eyeRoll(EYE_L, eye, 'fc-roll-l') + eyeRoll(EYE_R, eye, 'fc-roll-r')
      brows = brow('sly', -1) + brow('sly', 1)
      mouthMarkup = mouth('frown')
      extra = `<path d="M70 86 Q80 84 91 86" stroke="${INK}" stroke-width="2" opacity="0.25" fill="none"/><path d="M109 86 Q120 84 130 86" stroke="${INK}" stroke-width="2" opacity="0.25" fill="none"/>`
      break
    case 'avoid':
      eyes = eyeWide(EYE_L, eye, 4) + eyeWide(EYE_R, eye, 4)
      brows = brow('worried', -1) + brow('worried', 1)
      mouthMarkup = mouth('smallO')
      break
    case 'anxious':
      eyes = eyeOpen(EYE_L, eye, -2, true) + eyeOpen(EYE_R, eye, -2, true)
      brows = brow('worried', -1) + brow('worried', 1)
      mouthMarkup = mouth('wobble')
      break
    case 'conditional':
      eyes = eyeOpen(EYE_L, eye, 1) + eyeOpen(EYE_R, eye, 1)
      brows = brow('raised', -1) + brow('raised', 1)
      mouthMarkup = mouth('bigSmile')
      break
    case 'tease':
      eyes = `<g class="wink">${eyeShutHappy(EYE_L)}</g>` + eyeOpen(EYE_R, eye, 3)
      brows = brow('raised', -1) + brow('sly', 1)
      mouthMarkup = mouth('smirk')
      extra = `<path d="M95 116 Q100 118 106 115 Q104 124 99 122 Z" fill="#f48f96" stroke="#b8555a" stroke-width="1.4"/>`
      break
    case 'tsundere':
      eyes = eyeHalf(EYE_L, eye, -1) + eyeHalf(EYE_R, eye, -1)
      brows = brow('angry', -1) + brow('sly', 1)
      mouthMarkup = mouth('pout')
      break
    case 'tiredComply':
      eyes = eyeDroop(EYE_L, eye) + eyeDroop(EYE_R, eye)
      brows = brow('soft', -1) + brow('soft', 1)
      mouthMarkup = mouth('yawn')
      break
    case 'tentative':
      eyes = eyeOpen(EYE_L, eye, 4) + eyeOpen(EYE_R, eye, 4, true)
      brows = brow('worried', -1) + brow('raised', 1)
      mouthMarkup = mouth('wobble')
      // 半张脸藏在叶盘后：下方一片大叶子挡住左侧下巴
      extra = `<path d="M22 168 C22 136 44 122 76 124 C96 142 92 160 86 172 Z" fill="${look.dressShade}" opacity="0.96"/><path d="M22 168 C44 148 64 140 86 140" fill="none" stroke="${look.hairShade}" stroke-width="2.2" opacity="0.6"/>`
      break
    case 'reluctant':
      eyes = eyeHalf(EYE_L, eye, 3) + eyeHalf(EYE_R, eye, 3)
      brows = brow('sly', -1) + brow('sly', 1)
      mouthMarkup = mouth('wobble')
      break
    case 'closeComply':
      eyes = eyeShutHappy(EYE_L) + eyeShutHappy(EYE_R)
      brows = brow('soft', -1) + brow('soft', 1)
      mouthMarkup = mouth('bigSmile')
      break
    case 'fulfilled':
      eyes = eyeShutLaugh(EYE_L) + eyeShutLaugh(EYE_R)
      brows = brow('soft', -1) + brow('soft', 1)
      mouthMarkup = mouth('laugh')
      break
  }

  return `<svg class="face-svg" viewBox="0 0 200 172" role="img" aria-label="${profile.name}的面部表情：${kind}">
    <defs>
      <linearGradient id="fc-bg" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="${look.dress}" stop-opacity="0.35"/>
        <stop offset="1" stop-color="${look.dress}" stop-opacity="0.08"/>
      </linearGradient>
      <clipPath id="fc-roll-l"><ellipse cx="${EYE_L}" cy="${EYE_Y + 2}" rx="12.5" ry="10"/></clipPath>
      <clipPath id="fc-roll-r"><ellipse cx="${EYE_R}" cy="${EYE_Y + 2}" rx="12.5" ry="10"/></clipPath>
    </defs>
    <rect x="0" y="0" width="200" height="172" rx="20" fill="url(#fc-bg)"/>
    <!-- 肩膀与衣领 -->
    <path d="M40 172 C44 143 68 136 100 136 C132 136 156 143 160 172 Z" fill="${look.dress}"/>
    <path d="M84 136 L100 152 L116 136" fill="none" stroke="${look.dressShade}" stroke-width="3" stroke-linecap="round"/>
    <circle cx="100" cy="152" r="4.5" fill="${look.ribbon}"/>
    <!-- 后发 -->
    <ellipse cx="100" cy="86" rx="57" ry="53" fill="${look.hairShade}"/>
    <path d="M44 92 C38 118 42 136 56 146 C55 126 58 110 64 98 Z" fill="${look.hairShade}"/>
    <path d="M156 92 C162 118 158 136 144 146 C145 126 142 110 136 98 Z" fill="${look.hairShade}"/>
    <!-- 脖子 / 耳朵 / 脸 -->
    <rect x="89" y="120" width="22" height="20" rx="8" fill="${look.skin}"/>
    <ellipse cx="55" cy="94" rx="7" ry="9" fill="${look.skin}" stroke="${look.hairShade}" stroke-width="1.4" opacity="0.9"/>
    <ellipse cx="145" cy="94" rx="7" ry="9" fill="${look.skin}" stroke="${look.hairShade}" stroke-width="1.4" opacity="0.9"/>
    <ellipse cx="100" cy="88" rx="46" ry="44" fill="${look.skin}"/>
    <!-- 腮红 -->
    <ellipse cx="66" cy="105" rx="9.5" ry="5.5" fill="${look.ribbon}" opacity="0.55"/>
    <ellipse cx="134" cy="105" rx="9.5" ry="5.5" fill="${look.ribbon}" opacity="0.55"/>
    <!-- 刘海 -->
    <path d="M54 82 C56 52 76 38 100 38 C124 38 144 52 146 82 C136 70 124 64 113 72 C107 58 94 58 88 72 C76 64 64 70 54 82 Z" fill="${look.hair}"/>
    <path d="M100 38 C88 40 78 46 72 56" fill="none" stroke="${look.hairShade}" stroke-width="2.4" opacity="0.45" stroke-linecap="round"/>
    <!-- 头顶植物器官：两片嫩叶 + 小花苞 -->
    <g class="fc-sprout">
      <path d="M100 40 C92 24 78 22 70 28 C76 38 88 42 100 40 Z" fill="${look.hair}"/>
      <path d="M100 40 C108 24 122 22 130 28 C124 38 112 42 100 40 Z" fill="${look.hairShade}"/>
      <circle cx="100" cy="29" r="5.4" fill="${look.ribbon}"/>
      <circle cx="100" cy="29" r="2" fill="#fff6f0"/>
    </g>
    <!-- 表情：眉、眼、嘴 -->
    <g class="fc-brows">${brows}</g>
    <g class="fc-eyes">${eyes}</g>
    ${extra}
    <g class="fc-mouth">${mouthMarkup}</g>
    ${decorations(kind)}
  </svg>`
}
