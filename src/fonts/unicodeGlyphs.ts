export interface UnicodeGlyphItem {
  glyph: string;
  label: string;
}

export interface UnicodeGlyphGroup {
  category: string;
  items: readonly UnicodeGlyphItem[];
}

export const KEYBOARD_UNICODE_GLYPHS: readonly UnicodeGlyphGroup[] = [
  {
    category: "Modifiers",
    items: [
      { glyph: "⌘", label: "Command (Meta)" },
      { glyph: "⌥", label: "Option (Alt)" },
      { glyph: "⌃", label: "Control" },
      { glyph: "⇧", label: "Shift" },
      { glyph: "⇪", label: "Caps Lock" },
      { glyph: "❖", label: "Super / Diamond" },
      { glyph: "⊞", label: "Windows / Super" },
      { glyph: "🌐", label: "Globe / Fn" },
    ],
  },
  {
    category: "Editing & Control",
    items: [
      { glyph: "⌫", label: "Backspace" },
      { glyph: "⌦", label: "Forward Delete" },
      { glyph: "↵", label: "Return / Enter" },
      { glyph: "⏎", label: "Enter" },
      { glyph: "⇥", label: "Tab" },
      { glyph: "⇤", label: "Backtab" },
      { glyph: "⎋", label: "Escape" },
      { glyph: "␣", label: "Space" },
      { glyph: "⇞", label: "Page Up" },
      { glyph: "⇟", label: "Page Down" },
      { glyph: "↖", label: "Home" },
      { glyph: "↘", label: "End" },
    ],
  },
  {
    category: "Arrows",
    items: [
      { glyph: "←", label: "Left Arrow" },
      { glyph: "→", label: "Right Arrow" },
      { glyph: "↑", label: "Up Arrow" },
      { glyph: "↓", label: "Down Arrow" },
      { glyph: "◀", label: "Left Triangle" },
      { glyph: "▶", label: "Right Triangle" },
      { glyph: "▲", label: "Up Triangle" },
      { glyph: "▼", label: "Down Triangle" },
    ],
  },
  {
    category: "Media & System",
    items: [
      { glyph: "⏯", label: "Play / Pause" },
      { glyph: "⏮", label: "Previous Track" },
      { glyph: "⏭", label: "Next Track" },
      { glyph: "⏹", label: "Stop" },
      { glyph: "🔇", label: "Mute" },
      { glyph: "🔉", label: "Volume Down" },
      { glyph: "🔊", label: "Volume Up" },
      { glyph: "☀", label: "Brightness Up" },
      { glyph: "☼", label: "Brightness Down" },
      { glyph: "⏻", label: "Power" },
      { glyph: "⏾", label: "Sleep" },
      { glyph: "⏏", label: "Eject" },
    ],
  },
];
