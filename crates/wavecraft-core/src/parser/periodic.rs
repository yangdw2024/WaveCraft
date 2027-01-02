use std::collections::BTreeMap;

use super::types::{Atom3D, BondLink};

pub struct ElementMeta {
    pub z: u8,
    pub symbol: &'static str,
    pub name_zh: &'static str,
    pub color: &'static str,
    pub covalent_radius: f64,
    pub vdw_radius: f64,
}

const ELEMENTS: [ElementMeta; 119] = [
    ElementMeta {
        z: 0,
        symbol: "Bq",
        name_zh: "虚原子",
        color: "#94a3b8",
        covalent_radius: 0.30,
        vdw_radius: 1.00,
    },
    ElementMeta {
        z: 1,
        symbol: "H",
        name_zh: "氢",
        color: "#f8fafc",
        covalent_radius: 0.31,
        vdw_radius: 1.20,
    },
    ElementMeta {
        z: 2,
        symbol: "He",
        name_zh: "氦",
        color: "#67e8f9",
        covalent_radius: 0.28,
        vdw_radius: 1.40,
    },
    ElementMeta {
        z: 3,
        symbol: "Li",
        name_zh: "锂",
        color: "#c084fc",
        covalent_radius: 1.28,
        vdw_radius: 1.82,
    },
    ElementMeta {
        z: 4,
        symbol: "Be",
        name_zh: "铍",
        color: "#84cc16",
        covalent_radius: 0.96,
        vdw_radius: 1.53,
    },
    ElementMeta {
        z: 5,
        symbol: "B",
        name_zh: "硼",
        color: "#fda4af",
        covalent_radius: 0.84,
        vdw_radius: 1.92,
    },
    ElementMeta {
        z: 6,
        symbol: "C",
        name_zh: "碳",
        color: "#64748b",
        covalent_radius: 0.76,
        vdw_radius: 1.70,
    },
    ElementMeta {
        z: 7,
        symbol: "N",
        name_zh: "氮",
        color: "#3b82f6",
        covalent_radius: 0.71,
        vdw_radius: 1.55,
    },
    ElementMeta {
        z: 8,
        symbol: "O",
        name_zh: "氧",
        color: "#ef4444",
        covalent_radius: 0.66,
        vdw_radius: 1.52,
    },
    ElementMeta {
        z: 9,
        symbol: "F",
        name_zh: "氟",
        color: "#22c55e",
        covalent_radius: 0.57,
        vdw_radius: 1.47,
    },
    ElementMeta {
        z: 10,
        symbol: "Ne",
        name_zh: "氖",
        color: "#38bdf8",
        covalent_radius: 0.58,
        vdw_radius: 1.54,
    },
    ElementMeta {
        z: 11,
        symbol: "Na",
        name_zh: "钠",
        color: "#a855f7",
        covalent_radius: 1.66,
        vdw_radius: 2.27,
    },
    ElementMeta {
        z: 12,
        symbol: "Mg",
        name_zh: "镁",
        color: "#4ade80",
        covalent_radius: 1.41,
        vdw_radius: 1.73,
    },
    ElementMeta {
        z: 13,
        symbol: "Al",
        name_zh: "铝",
        color: "#94a3b8",
        covalent_radius: 1.21,
        vdw_radius: 1.84,
    },
    ElementMeta {
        z: 14,
        symbol: "Si",
        name_zh: "硅",
        color: "#fbbf24",
        covalent_radius: 1.11,
        vdw_radius: 2.10,
    },
    ElementMeta {
        z: 15,
        symbol: "P",
        name_zh: "磷",
        color: "#f97316",
        covalent_radius: 1.07,
        vdw_radius: 1.80,
    },
    ElementMeta {
        z: 16,
        symbol: "S",
        name_zh: "硫",
        color: "#eab308",
        covalent_radius: 1.05,
        vdw_radius: 1.80,
    },
    ElementMeta {
        z: 17,
        symbol: "Cl",
        name_zh: "氯",
        color: "#10b981",
        covalent_radius: 1.02,
        vdw_radius: 1.75,
    },
    ElementMeta {
        z: 18,
        symbol: "Ar",
        name_zh: "氩",
        color: "#22d3ee",
        covalent_radius: 1.06,
        vdw_radius: 1.88,
    },
    ElementMeta {
        z: 19,
        symbol: "K",
        name_zh: "钾",
        color: "#9333ea",
        covalent_radius: 2.03,
        vdw_radius: 2.75,
    },
    ElementMeta {
        z: 20,
        symbol: "Ca",
        name_zh: "钙",
        color: "#16a34a",
        covalent_radius: 1.76,
        vdw_radius: 2.31,
    },
    ElementMeta {
        z: 21,
        symbol: "Sc",
        name_zh: "钪",
        color: "#cbd5e1",
        covalent_radius: 1.70,
        vdw_radius: 2.11,
    },
    ElementMeta {
        z: 22,
        symbol: "Ti",
        name_zh: "钛",
        color: "#94a3b8",
        covalent_radius: 1.60,
        vdw_radius: 2.00,
    },
    ElementMeta {
        z: 23,
        symbol: "V",
        name_zh: "钒",
        color: "#94a3b8",
        covalent_radius: 1.53,
        vdw_radius: 2.00,
    },
    ElementMeta {
        z: 24,
        symbol: "Cr",
        name_zh: "铬",
        color: "#60a5fa",
        covalent_radius: 1.39,
        vdw_radius: 2.00,
    },
    ElementMeta {
        z: 25,
        symbol: "Mn",
        name_zh: "锰",
        color: "#c084fc",
        covalent_radius: 1.39,
        vdw_radius: 2.00,
    },
    ElementMeta {
        z: 26,
        symbol: "Fe",
        name_zh: "铁",
        color: "#ea580c",
        covalent_radius: 1.32,
        vdw_radius: 2.00,
    },
    ElementMeta {
        z: 27,
        symbol: "Co",
        name_zh: "钴",
        color: "#f472b6",
        covalent_radius: 1.26,
        vdw_radius: 2.00,
    },
    ElementMeta {
        z: 28,
        symbol: "Ni",
        name_zh: "镍",
        color: "#22c55e",
        covalent_radius: 1.24,
        vdw_radius: 1.63,
    },
    ElementMeta {
        z: 29,
        symbol: "Cu",
        name_zh: "铜",
        color: "#d97706",
        covalent_radius: 1.32,
        vdw_radius: 1.40,
    },
    ElementMeta {
        z: 30,
        symbol: "Zn",
        name_zh: "锌",
        color: "#64748b",
        covalent_radius: 1.22,
        vdw_radius: 1.39,
    },
    ElementMeta {
        z: 31,
        symbol: "Ga",
        name_zh: "镓",
        color: "#a16207",
        covalent_radius: 1.22,
        vdw_radius: 1.87,
    },
    ElementMeta {
        z: 32,
        symbol: "Ge",
        name_zh: "锗",
        color: "#0d9488",
        covalent_radius: 1.20,
        vdw_radius: 2.11,
    },
    ElementMeta {
        z: 33,
        symbol: "As",
        name_zh: "砷",
        color: "#a855f7",
        covalent_radius: 1.19,
        vdw_radius: 1.85,
    },
    ElementMeta {
        z: 34,
        symbol: "Se",
        name_zh: "硒",
        color: "#f59e0b",
        covalent_radius: 1.20,
        vdw_radius: 1.90,
    },
    ElementMeta {
        z: 35,
        symbol: "Br",
        name_zh: "溴",
        color: "#b91c1c",
        covalent_radius: 1.20,
        vdw_radius: 1.85,
    },
    ElementMeta {
        z: 36,
        symbol: "Kr",
        name_zh: "氪",
        color: "#38bdf8",
        covalent_radius: 1.16,
        vdw_radius: 2.02,
    },
    ElementMeta {
        z: 37,
        symbol: "Rb",
        name_zh: "铷",
        color: "#7e22ce",
        covalent_radius: 2.20,
        vdw_radius: 3.03,
    },
    ElementMeta {
        z: 38,
        symbol: "Sr",
        name_zh: "锶",
        color: "#15803d",
        covalent_radius: 1.95,
        vdw_radius: 2.49,
    },
    ElementMeta {
        z: 39,
        symbol: "Y",
        name_zh: "钇",
        color: "#67e8f9",
        covalent_radius: 1.90,
        vdw_radius: 2.32,
    },
    ElementMeta {
        z: 40,
        symbol: "Zr",
        name_zh: "锆",
        color: "#38bdf8",
        covalent_radius: 1.75,
        vdw_radius: 2.23,
    },
    ElementMeta {
        z: 41,
        symbol: "Nb",
        name_zh: "铌",
        color: "#0ea5e9",
        covalent_radius: 1.64,
        vdw_radius: 2.18,
    },
    ElementMeta {
        z: 42,
        symbol: "Mo",
        name_zh: "钼",
        color: "#0284c7",
        covalent_radius: 1.54,
        vdw_radius: 2.17,
    },
    ElementMeta {
        z: 43,
        symbol: "Tc",
        name_zh: "锝",
        color: "#0d9488",
        covalent_radius: 1.47,
        vdw_radius: 2.16,
    },
    ElementMeta {
        z: 44,
        symbol: "Ru",
        name_zh: "钌",
        color: "#06b6d4",
        covalent_radius: 1.46,
        vdw_radius: 2.05,
    },
    ElementMeta {
        z: 45,
        symbol: "Rh",
        name_zh: "铑",
        color: "#0891b2",
        covalent_radius: 1.42,
        vdw_radius: 2.00,
    },
    ElementMeta {
        z: 46,
        symbol: "Pd",
        name_zh: "钯",
        color: "#0e7490",
        covalent_radius: 1.39,
        vdw_radius: 1.63,
    },
    ElementMeta {
        z: 47,
        symbol: "Ag",
        name_zh: "银",
        color: "#cbd5e1",
        covalent_radius: 1.45,
        vdw_radius: 1.72,
    },
    ElementMeta {
        z: 48,
        symbol: "Cd",
        name_zh: "镉",
        color: "#fde047",
        covalent_radius: 1.44,
        vdw_radius: 1.58,
    },
    ElementMeta {
        z: 49,
        symbol: "In",
        name_zh: "铟",
        color: "#a16207",
        covalent_radius: 1.42,
        vdw_radius: 1.93,
    },
    ElementMeta {
        z: 50,
        symbol: "Sn",
        name_zh: "锡",
        color: "#64748b",
        covalent_radius: 1.39,
        vdw_radius: 2.17,
    },
    ElementMeta {
        z: 51,
        symbol: "Sb",
        name_zh: "锑",
        color: "#9333ea",
        covalent_radius: 1.39,
        vdw_radius: 2.06,
    },
    ElementMeta {
        z: 52,
        symbol: "Te",
        name_zh: "碲",
        color: "#d97706",
        covalent_radius: 1.38,
        vdw_radius: 2.06,
    },
    ElementMeta {
        z: 53,
        symbol: "I",
        name_zh: "碘",
        color: "#7e22ce",
        covalent_radius: 1.39,
        vdw_radius: 1.98,
    },
    ElementMeta {
        z: 54,
        symbol: "Xe",
        name_zh: "氙",
        color: "#0284c7",
        covalent_radius: 1.40,
        vdw_radius: 2.16,
    },
    ElementMeta {
        z: 55,
        symbol: "Cs",
        name_zh: "铯",
        color: "#6b21a8",
        covalent_radius: 2.44,
        vdw_radius: 3.43,
    },
    ElementMeta {
        z: 56,
        symbol: "Ba",
        name_zh: "钡",
        color: "#15803d",
        covalent_radius: 2.15,
        vdw_radius: 2.68,
    },
    ElementMeta {
        z: 57,
        symbol: "La",
        name_zh: "镧",
        color: "#38bdf8",
        covalent_radius: 2.07,
        vdw_radius: 2.43,
    },
    ElementMeta {
        z: 58,
        symbol: "Ce",
        name_zh: "铈",
        color: "#fef08a",
        covalent_radius: 2.04,
        vdw_radius: 2.42,
    },
    ElementMeta {
        z: 59,
        symbol: "Pr",
        name_zh: "镨",
        color: "#bbf7d0",
        covalent_radius: 2.03,
        vdw_radius: 2.40,
    },
    ElementMeta {
        z: 60,
        symbol: "Nd",
        name_zh: "钕",
        color: "#86efac",
        covalent_radius: 2.01,
        vdw_radius: 2.39,
    },
    ElementMeta {
        z: 61,
        symbol: "Pm",
        name_zh: "钷",
        color: "#6ee7b7",
        covalent_radius: 1.99,
        vdw_radius: 2.38,
    },
    ElementMeta {
        z: 62,
        symbol: "Sm",
        name_zh: "钐",
        color: "#4ade80",
        covalent_radius: 1.98,
        vdw_radius: 2.36,
    },
    ElementMeta {
        z: 63,
        symbol: "Eu",
        name_zh: "铕",
        color: "#34d399",
        covalent_radius: 1.98,
        vdw_radius: 2.35,
    },
    ElementMeta {
        z: 64,
        symbol: "Gd",
        name_zh: "钆",
        color: "#2dd4bf",
        covalent_radius: 1.96,
        vdw_radius: 2.34,
    },
    ElementMeta {
        z: 65,
        symbol: "Tb",
        name_zh: "铽",
        color: "#14b8a6",
        covalent_radius: 1.94,
        vdw_radius: 2.33,
    },
    ElementMeta {
        z: 66,
        symbol: "Dy",
        name_zh: "镝",
        color: "#10b981",
        covalent_radius: 1.92,
        vdw_radius: 2.31,
    },
    ElementMeta {
        z: 67,
        symbol: "Ho",
        name_zh: "钬",
        color: "#059669",
        covalent_radius: 1.92,
        vdw_radius: 2.30,
    },
    ElementMeta {
        z: 68,
        symbol: "Er",
        name_zh: "铒",
        color: "#047857",
        covalent_radius: 1.89,
        vdw_radius: 2.29,
    },
    ElementMeta {
        z: 69,
        symbol: "Tm",
        name_zh: "铥",
        color: "#0d9488",
        covalent_radius: 1.90,
        vdw_radius: 2.27,
    },
    ElementMeta {
        z: 70,
        symbol: "Yb",
        name_zh: "镱",
        color: "#0f766e",
        covalent_radius: 1.87,
        vdw_radius: 2.26,
    },
    ElementMeta {
        z: 71,
        symbol: "Lu",
        name_zh: "镥",
        color: "#115e59",
        covalent_radius: 1.87,
        vdw_radius: 2.24,
    },
    ElementMeta {
        z: 72,
        symbol: "Hf",
        name_zh: "铪",
        color: "#38bdf8",
        covalent_radius: 1.75,
        vdw_radius: 2.23,
    },
    ElementMeta {
        z: 73,
        symbol: "Ta",
        name_zh: "钽",
        color: "#0ea5e9",
        covalent_radius: 1.70,
        vdw_radius: 2.22,
    },
    ElementMeta {
        z: 74,
        symbol: "W",
        name_zh: "钨",
        color: "#0284c7",
        covalent_radius: 1.62,
        vdw_radius: 2.18,
    },
    ElementMeta {
        z: 75,
        symbol: "Re",
        name_zh: "铼",
        color: "#38bdf8",
        covalent_radius: 1.51,
        vdw_radius: 2.05,
    },
    ElementMeta {
        z: 76,
        symbol: "Os",
        name_zh: "锇",
        color: "#1d4ed8",
        covalent_radius: 1.44,
        vdw_radius: 2.16,
    },
    ElementMeta {
        z: 77,
        symbol: "Ir",
        name_zh: "铱",
        color: "#1e40af",
        covalent_radius: 1.41,
        vdw_radius: 2.13,
    },
    ElementMeta {
        z: 78,
        symbol: "Pt",
        name_zh: "铂",
        color: "#cbd5e1",
        covalent_radius: 1.36,
        vdw_radius: 1.75,
    },
    ElementMeta {
        z: 79,
        symbol: "Au",
        name_zh: "金",
        color: "#facc15",
        covalent_radius: 1.36,
        vdw_radius: 1.66,
    },
    ElementMeta {
        z: 80,
        symbol: "Hg",
        name_zh: "汞",
        color: "#94a3b8",
        covalent_radius: 1.32,
        vdw_radius: 1.55,
    },
    ElementMeta {
        z: 81,
        symbol: "Tl",
        name_zh: "铊",
        color: "#9a3412",
        covalent_radius: 1.45,
        vdw_radius: 1.96,
    },
    ElementMeta {
        z: 82,
        symbol: "Pb",
        name_zh: "铅",
        color: "#475569",
        covalent_radius: 1.46,
        vdw_radius: 2.02,
    },
    ElementMeta {
        z: 83,
        symbol: "Bi",
        name_zh: "铋",
        color: "#9333ea",
        covalent_radius: 1.48,
        vdw_radius: 2.07,
    },
    ElementMeta {
        z: 84,
        symbol: "Po",
        name_zh: "钋",
        color: "#b45309",
        covalent_radius: 1.40,
        vdw_radius: 1.97,
    },
    ElementMeta {
        z: 85,
        symbol: "At",
        name_zh: "砹",
        color: "#78350f",
        covalent_radius: 1.50,
        vdw_radius: 2.02,
    },
    ElementMeta {
        z: 86,
        symbol: "Rn",
        name_zh: "氡",
        color: "#0369a1",
        covalent_radius: 1.50,
        vdw_radius: 2.20,
    },
    ElementMeta {
        z: 87,
        symbol: "Fr",
        name_zh: "钫",
        color: "#581c87",
        covalent_radius: 2.60,
        vdw_radius: 3.48,
    },
    ElementMeta {
        z: 88,
        symbol: "Ra",
        name_zh: "镭",
        color: "#166534",
        covalent_radius: 2.21,
        vdw_radius: 2.83,
    },
    ElementMeta {
        z: 89,
        symbol: "Ac",
        name_zh: "锕",
        color: "#38bdf8",
        covalent_radius: 2.15,
        vdw_radius: 2.47,
    },
    ElementMeta {
        z: 90,
        symbol: "Th",
        name_zh: "钍",
        color: "#0ea5e9",
        covalent_radius: 2.06,
        vdw_radius: 2.45,
    },
    ElementMeta {
        z: 91,
        symbol: "Pa",
        name_zh: "镤",
        color: "#0284c7",
        covalent_radius: 2.00,
        vdw_radius: 2.43,
    },
    ElementMeta {
        z: 92,
        symbol: "U",
        name_zh: "铀",
        color: "#0369a1",
        covalent_radius: 1.96,
        vdw_radius: 2.41,
    },
    ElementMeta {
        z: 93,
        symbol: "Np",
        name_zh: "镎",
        color: "#075985",
        covalent_radius: 1.90,
        vdw_radius: 2.39,
    },
    ElementMeta {
        z: 94,
        symbol: "Pu",
        name_zh: "钚",
        color: "#1d4ed8",
        covalent_radius: 1.87,
        vdw_radius: 2.43,
    },
    ElementMeta {
        z: 95,
        symbol: "Am",
        name_zh: "镅",
        color: "#4f46e5",
        covalent_radius: 1.80,
        vdw_radius: 2.44,
    },
    ElementMeta {
        z: 96,
        symbol: "Cm",
        name_zh: "锔",
        color: "#6d28d9",
        covalent_radius: 1.69,
        vdw_radius: 2.45,
    },
    ElementMeta {
        z: 97,
        symbol: "Bk",
        name_zh: "锫",
        color: "#7c3aed",
        covalent_radius: 1.68,
        vdw_radius: 2.44,
    },
    ElementMeta {
        z: 98,
        symbol: "Cf",
        name_zh: "锎",
        color: "#9333ea",
        covalent_radius: 1.68,
        vdw_radius: 2.45,
    },
    ElementMeta {
        z: 99,
        symbol: "Es",
        name_zh: "锿",
        color: "#a855f7",
        covalent_radius: 1.65,
        vdw_radius: 2.45,
    },
    ElementMeta {
        z: 100,
        symbol: "Fm",
        name_zh: "镄",
        color: "#c026d3",
        covalent_radius: 1.67,
        vdw_radius: 2.45,
    },
    ElementMeta {
        z: 101,
        symbol: "Md",
        name_zh: "钔",
        color: "#db2777",
        covalent_radius: 1.73,
        vdw_radius: 2.46,
    },
    ElementMeta {
        z: 102,
        symbol: "No",
        name_zh: "锘",
        color: "#be185d",
        covalent_radius: 1.76,
        vdw_radius: 2.46,
    },
    ElementMeta {
        z: 103,
        symbol: "Lr",
        name_zh: "铹",
        color: "#9f1239",
        covalent_radius: 1.61,
        vdw_radius: 2.46,
    },
    ElementMeta {
        z: 104,
        symbol: "Rf",
        name_zh: "𬬻",
        color: "#dc2626",
        covalent_radius: 1.57,
        vdw_radius: 2.30,
    },
    ElementMeta {
        z: 105,
        symbol: "Db",
        name_zh: "𬭊",
        color: "#e11d48",
        covalent_radius: 1.49,
        vdw_radius: 2.30,
    },
    ElementMeta {
        z: 106,
        symbol: "Sg",
        name_zh: "𬭳",
        color: "#ef4444",
        covalent_radius: 1.43,
        vdw_radius: 2.30,
    },
    ElementMeta {
        z: 107,
        symbol: "Bh",
        name_zh: "𬭛",
        color: "#f97316",
        covalent_radius: 1.41,
        vdw_radius: 2.30,
    },
    ElementMeta {
        z: 108,
        symbol: "Hs",
        name_zh: "𬭶",
        color: "#ea580c",
        covalent_radius: 1.34,
        vdw_radius: 2.30,
    },
    ElementMeta {
        z: 109,
        symbol: "Mt",
        name_zh: "鿏",
        color: "#c2410c",
        covalent_radius: 1.29,
        vdw_radius: 2.30,
    },
    ElementMeta {
        z: 110,
        symbol: "Ds",
        name_zh: "𫟼",
        color: "#9a3412",
        covalent_radius: 1.28,
        vdw_radius: 2.30,
    },
    ElementMeta {
        z: 111,
        symbol: "Rg",
        name_zh: "𬬭",
        color: "#b45309",
        covalent_radius: 1.21,
        vdw_radius: 2.30,
    },
    ElementMeta {
        z: 112,
        symbol: "Cn",
        name_zh: "鿔",
        color: "#d97706",
        covalent_radius: 1.22,
        vdw_radius: 2.30,
    },
    ElementMeta {
        z: 113,
        symbol: "Nh",
        name_zh: "鿭",
        color: "#64748b",
        covalent_radius: 1.36,
        vdw_radius: 2.30,
    },
    ElementMeta {
        z: 114,
        symbol: "Fl",
        name_zh: "𫓧",
        color: "#475569",
        covalent_radius: 1.43,
        vdw_radius: 2.30,
    },
    ElementMeta {
        z: 115,
        symbol: "Mc",
        name_zh: "镆",
        color: "#6b21a8",
        covalent_radius: 1.62,
        vdw_radius: 2.30,
    },
    ElementMeta {
        z: 116,
        symbol: "Lv",
        name_zh: "𫟷",
        color: "#7e22ce",
        covalent_radius: 1.75,
        vdw_radius: 2.30,
    },
    ElementMeta {
        z: 117,
        symbol: "Ts",
        name_zh: "鿬",
        color: "#86198f",
        covalent_radius: 1.65,
        vdw_radius: 2.30,
    },
    ElementMeta {
        z: 118,
        symbol: "Og",
        name_zh: "气",
        color: "#0369a1",
        covalent_radius: 1.57,
        vdw_radius: 2.30,
    },
];

pub fn element_by_z(z: u8) -> &'static ElementMeta {
    ELEMENTS.get(z as usize).unwrap_or(&ELEMENTS[0])
}

pub fn element_by_symbol(sym: &str) -> &'static ElementMeta {
    let clean = sym.trim();
    ELEMENTS
        .iter()
        .find(|e| e.symbol.eq_ignore_ascii_case(clean))
        .unwrap_or(&ELEMENTS[0])
}

pub fn atomic_symbol(z: u8) -> &'static str {
    element_by_z(z).symbol
}

pub fn make_atom(index: usize, symbol_or_z: &str, x: f64, y: f64, z: f64) -> Atom3D {
    let meta = if let Ok(zn) = symbol_or_z.trim().parse::<u8>() {
        element_by_z(zn)
    } else {
        element_by_symbol(symbol_or_z)
    };
    let sym = if meta.z == 0 && !symbol_or_z.trim().is_empty() {
        symbol_or_z.trim().to_string()
    } else {
        meta.symbol.to_string()
    };
    Atom3D {
        index,
        symbol: sym,
        atomic_number: meta.z,
        x,
        y,
        z,
        color: meta.color.to_string(),
        covalent_radius: meta.covalent_radius,
        vdw_radius: meta.vdw_radius,
        charge: None,
    }
}

fn is_monovalent_terminal(z: u8) -> bool {
    matches!(z, 1 | 9 | 17 | 35 | 53) // H, F, Cl, Br, I
}

fn infer_pair_bond_order(z1: u8, z2: u8, dist: f64, sum_rcov: f64) -> f64 {
    if is_monovalent_terminal(z1) || is_monovalent_terminal(z2) {
        return 1.0;
    }
    let (lo, hi) = if z1 <= z2 { (z1, z2) } else { (z2, z1) };
    match (lo, hi) {
        // C-C: triple <= 1.24, double <= 1.36, aromatic/conjugated 1.36..1.43, single > 1.43
        (6, 6) => {
            if dist <= 1.24 {
                3.0
            } else if dist <= 1.36 {
                2.0
            } else {
                1.0
            }
        }
        // C-N: triple <= 1.19, double <= 1.32, single > 1.32
        (6, 7) => {
            if dist <= 1.19 {
                3.0
            } else if dist <= 1.32 {
                2.0
            } else {
                1.0
            }
        }
        // C-O: triple (CO) <= 1.16, double (C=O) <= 1.27, single > 1.27
        (6, 8) => {
            if dist <= 1.16 {
                3.0
            } else if dist <= 1.27 {
                2.0
            } else {
                1.0
            }
        }
        // N-N: triple <= 1.14, double <= 1.29
        (7, 7) => {
            if dist <= 1.14 {
                3.0
            } else if dist <= 1.29 {
                2.0
            } else {
                1.0
            }
        }
        // N-O: double <= 1.25
        (7, 8) => {
            if dist <= 1.25 {
                2.0
            } else {
                1.0
            }
        }
        // O-O: double (O2) <= 1.26
        (8, 8) => {
            if dist <= 1.26 {
                2.0
            } else {
                1.0
            }
        }
        // C-S: double (C=S) <= 1.66
        (6, 16) => {
            if dist <= 1.66 {
                2.0
            } else {
                1.0
            }
        }
        // O-S (S=O) <= 1.52, O-P (P=O) <= 1.54
        (8, 16) => {
            if dist <= 1.52 {
                2.0
            } else {
                1.0
            }
        }
        (8, 15) => {
            if dist <= 1.54 {
                2.0
            } else {
                1.0
            }
        }
        // General heuristic for other p-block multiple bonds
        _ => {
            if dist < 0.78 * sum_rcov {
                3.0
            } else if dist < 0.87 * sum_rcov {
                2.0
            } else {
                1.0
            }
        }
    }
}

fn is_aromatic_bond_length(z1: u8, z2: u8, dist: f64) -> bool {
    let (lo, hi) = if z1 <= z2 { (z1, z2) } else { (z2, z1) };
    match (lo, hi) {
        (6, 6) => (1.35..=1.445).contains(&dist),
        (6, 7) => (1.30..=1.41).contains(&dist),
        (7, 7) => (1.27..=1.39).contains(&dist),
        (6, 8) => (1.31..=1.40).contains(&dist),
        (6, 16) => (1.67..=1.77).contains(&dist),
        (7, 8) => (1.30..=1.42).contains(&dist),
        _ => false,
    }
}

pub fn compute_bonds(atoms: &[Atom3D]) -> Vec<BondLink> {
    let mut bonds = Vec::new();
    let n = atoms.len();
    for i in 0..n {
        for j in (i + 1)..n {
            let a = &atoms[i];
            let b = &atoms[j];
            let dx = a.x - b.x;
            let dy = a.y - b.y;
            let dz = a.z - b.z;
            let dist = (dx * dx + dy * dy + dz * dz).sqrt();
            let sum_rcov = a.covalent_radius + b.covalent_radius;
            let threshold = 1.25 * sum_rcov;
            if dist > 0.35 && dist <= threshold {
                let order = infer_pair_bond_order(a.atomic_number, b.atomic_number, dist, sum_rcov);
                bonds.push(BondLink {
                    atom1: a.index,
                    atom2: b.index,
                    symbol1: a.symbol.clone(),
                    symbol2: b.symbol.clone(),
                    length: (dist * 10000.0).round() / 10000.0,
                    order,
                });
            }
        }
    }

    // Detect 5- and 6-membered conjugated/aromatic rings and mark their ring bonds as order 1.5
    if !bonds.is_empty() && n <= 2500 {
        let mut idx_by_atom: std::collections::HashMap<usize, usize> =
            std::collections::HashMap::with_capacity(n);
        for (pos, a) in atoms.iter().enumerate() {
            idx_by_atom.insert(a.index, pos);
        }
        let mut adj: Vec<Vec<(usize, usize)>> = vec![Vec::new(); n];
        for (bi, b) in bonds.iter().enumerate() {
            if let (Some(&u), Some(&v)) = (idx_by_atom.get(&b.atom1), idx_by_atom.get(&b.atom2)) {
                adj[u].push((v, bi));
                adj[v].push((u, bi));
            }
        }
        let mut aromatic_bond_flags = vec![false; bonds.len()];
        for (bi, b) in bonds.iter().enumerate() {
            let (Some(&u), Some(&v)) = (idx_by_atom.get(&b.atom1), idx_by_atom.get(&b.atom2))
            else {
                continue;
            };
            if !is_aromatic_bond_length(atoms[u].atomic_number, atoms[v].atomic_number, b.length) {
                continue;
            }
            // BFS for shortest alternate path between u and v using only aromatic-eligible edges of length 4 or 5 (5- or 6-membered ring)
            let mut visited = vec![false; n];
            let mut queue = std::collections::VecDeque::new();
            visited[u] = true;
            queue.push_back((u, 0usize));
            let mut in_arom_ring = false;
            while let Some((cur, depth)) = queue.pop_front() {
                if depth >= 5 {
                    continue;
                }
                for &(nxt, eidx) in &adj[cur] {
                    if eidx == bi {
                        continue;
                    }
                    let eb = &bonds[eidx];
                    if !is_aromatic_bond_length(
                        atoms[cur].atomic_number,
                        atoms[nxt].atomic_number,
                        eb.length,
                    ) {
                        continue;
                    }
                    if nxt == v && (depth == 3 || depth == 4) {
                        in_arom_ring = true;
                        break;
                    }
                    if !visited[nxt] && nxt != v {
                        visited[nxt] = true;
                        queue.push_back((nxt, depth + 1));
                    }
                }
                if in_arom_ring {
                    break;
                }
            }
            if in_arom_ring {
                aromatic_bond_flags[bi] = true;
            }
        }
        for (bi, is_arom) in aromatic_bond_flags.into_iter().enumerate() {
            if is_arom {
                bonds[bi].order = 1.5;
            }
        }
    }

    bonds
}

pub fn compute_formula(atoms: &[Atom3D]) -> String {
    if atoms.is_empty() {
        return String::new();
    }
    let mut counts: BTreeMap<String, usize> = BTreeMap::new();
    for a in atoms {
        *counts.entry(a.symbol.clone()).or_insert(0) += 1;
    }
    // Hill system: C first, then H, then alphabetical
    let mut parts = Vec::new();
    if let Some(c) = counts.remove("C") {
        parts.push(if c == 1 {
            "C".to_string()
        } else {
            format!("C{c}")
        });
        if let Some(h) = counts.remove("H") {
            parts.push(if h == 1 {
                "H".to_string()
            } else {
                format!("H{h}")
            });
        }
    }
    for (sym, cnt) in counts {
        parts.push(if cnt == 1 { sym } else { format!("{sym}{cnt}") });
    }
    parts.join("")
}
