export const DEFAULT_PREFERENCES = {
  theme: "cyan",
  customColor: "#51e8ff",
  glow: 65,
  boardSkin: "neon",
  pieceSkin: "classic",
  cardBack: "nebula",
  background: "void",
  sound: true,
  haptics: true,
  animations: true,
};

const validThemes = new Set(["cyan", "magenta", "lime", "gold", "custom"]);
const validBoardSkins = new Set(["neon", "wood", "glass"]);
const validPieceSkins = new Set(["classic", "minimal", "cosmic"]);
const validCardBacks = new Set(["nebula", "grid", "comet"]);
const validBackgrounds = new Set(["void", "aurora", "stars"]);

export function sanitizePreferences(input: Record<string, unknown>) {
  const color = typeof input.customColor === "string" && /^#[0-9a-f]{6}$/i.test(input.customColor) ? input.customColor : DEFAULT_PREFERENCES.customColor;
  const number = Number(input.glow);
  return {
    theme: typeof input.theme === "string" && validThemes.has(input.theme) ? input.theme : DEFAULT_PREFERENCES.theme,
    customColor: color,
    glow: Number.isFinite(number) ? Math.max(0, Math.min(100, Math.round(number))) : DEFAULT_PREFERENCES.glow,
    boardSkin: typeof input.boardSkin === "string" && validBoardSkins.has(input.boardSkin) ? input.boardSkin : DEFAULT_PREFERENCES.boardSkin,
    pieceSkin: typeof input.pieceSkin === "string" && validPieceSkins.has(input.pieceSkin) ? input.pieceSkin : DEFAULT_PREFERENCES.pieceSkin,
    cardBack: typeof input.cardBack === "string" && validCardBacks.has(input.cardBack) ? input.cardBack : DEFAULT_PREFERENCES.cardBack,
    background: typeof input.background === "string" && validBackgrounds.has(input.background) ? input.background : DEFAULT_PREFERENCES.background,
    sound: input.sound !== false,
    haptics: input.haptics !== false,
    animations: input.animations !== false,
  };
}
