export const $ = (id) => document.getElementById(id);

export const FLAG_COLORS = {
    green: '#1dd284', yellow: '#d2cc1d', red: '#d22c1d',
    blue: '#3b5f8f', white: '#f5f5f7', black: '#222'
};
export const BANDS = [
    { id: 1, label: 'C1', max: 15 },
    { id: 2, label: 'C2', max: 32 },
    { id: 3, label: 'C3', max: 44 },
    { id: 4, label: 'C4', max: 69 },
    { id: 5, label: 'C5', max: Infinity }
]

export const COMPOUNDS = [
    { id: 'hard', ring: 'var(--white)', label: 'Hard', letter: 'H', max: 1 },
    { id: 'med', ring: 'var(--yellow)', label: 'Medium', letter: 'M', max: 2 },
    { id: 'soft', ring: 'var(--red)', label: 'Soft', letter: 'S', max: 3 }
]