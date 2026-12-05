const KEY = 'formation:units'

const WIND = {
    mph: { label: 'mph',  conv: (mph) => mph },
    kmh: { label: 'km/h', conv: (mph) => mph * 1.609344 },
    ms:  { label: 'm/s',  conv: (mph) => mph * 0.44704, digits: 1 },
    kn:  { label: 'kn',   conv: (mph) => mph * 0.868976 },
    bft: { label: 'Bft', conv: (mph) => BEAUFORT_MPH.filter(min => mph >= min).length }
}

const BEAUFORT_MPH = [1, 4, 8, 13, 19, 25, 32, 39, 47, 55, 64, 73];

const VALID = {
    temp:   ['F', 'C', 'K'],
    wind:   Object.keys(WIND),
    precip: ['in', 'mm', 'fth'],
    dist:   ['mi', 'km']
}

function clean(saved) {
  return Object.fromEntries(
    Object.keys(VALID).map(k => [
      k,
      VALID[k].includes(saved?.[k]) ? saved[k] : VALID[k][0]
    ])
  );
}

function load() {
    try { return clean(JSON.parse(localStorage.getItem(KEY))) }
    catch { return clean(null) }
}

let current
export const getUnits = () => (current ??= load())

export function setUnits(patch) {
    current = clean({ ...getUnits(), ...patch })
    try { localStorage.setItem(KEY, JSON.stringify(current)) } catch { }
    return current
}

addEventListener('storage', (e) => { if (e.key === KEY) current = undefined })

/* ---------- format ---------- */

export function fmtTemp(f) {
    if (f == null) return null

    const { temp } = getUnits()
    if (temp === 'K') return `${Math.round((f - 32) * 5 / 9 + 273.15)} K`
    if (temp === 'C') return `${Math.round((f - 32) * 5 / 9)}°`
    return `${Math.round(f)}°`
}

const num = (n, digits = 0) => String(Number(n.toFixed(digits)))

export function fmtWind(mph) {
    if (mph == null) return null

    const { label, conv, digits } = WIND[getUnits().wind]
    return `${num(conv(mph), digits)} ${label}`
}

export function fmtWindText(text) {
    const nums = (text ?? '').match(/\d+/g)?.map(Number)
    if (!nums?.length) return null
    const { label, conv, digits } = WIND[getUnits().wind]
    const [lo, hi] = [nums[0], nums[nums.length - 1]].map(n => num(conv(n), digits))
    return `${lo === hi ? lo : `${lo}–${hi}`} ${label}`
}

export function fmtDistance(mi) {
    if (mi == null) return null

    const km = getUnits().dist === 'km'
    if (mi >= 10) return km ? '16+ km' : '10+ mi'
    return `${num(km ? mi * 1.609344 : mi, 1)} ${km ? 'km' : 'mi'}`
}

export function fmtPrecip(mm) {
    if (mm == null) return null

    if (getUnits().precip === 'in') return `${num(mm / 25.4, 2)} in`
    if (getUnits().precip === 'fth') return `${num(mm / 1828.8, 4)} fth`
    return mm >= 10 ? `${num(mm / 10, 1)} cm` : `${num(mm, 2)} mm`
}