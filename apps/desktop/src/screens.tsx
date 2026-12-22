// The app's destinations. To add one: write the screen component, add an entry here.
// To replace a screen, keep its export name and edit its file: nothing else changes.
import type { ComponentType, ReactNode } from "react";
import {
  ConversationIcon,
  DrillIcon,
  type IconProps,
  ProgressIcon,
  SettingsIcon,
} from "./components/icons";
import { ConversationScreen } from "./features/conversation/ConversationScreen";
import { DrillScreen } from "./features/drill/DrillScreen";
import { ProgressScreen } from "./features/progress/ProgressScreen";
import { SettingsScreen } from "./features/settings/SettingsScreen";

/** What the shell passes to every screen. */
export interface ScreenProps {
  /** Scorer and model voice are loaded: recording and listening can start. */
  modelsReady: boolean;
  /** The transcription model is loaded: spoken conversation turns and rhythm analysis work. */
  asrReady: boolean;
}

export interface ScreenDef {
  id: string;
  /** Hash path: the screen lives at "#/<path>". */
  path: string;
  /** Navigation label, also the document title. */
  label: string;
  icon: (props: IconProps) => ReactNode;
  component: ComponentType<ScreenProps>;
}

export const SCREENS = [
  { id: "drill", path: "allenamento", label: "Allenamento", icon: DrillIcon, component: DrillScreen },
  {
    id: "conversation",
    path: "conversazione",
    label: "Conversazione",
    icon: ConversationIcon,
    component: ConversationScreen,
  },
  { id: "progress", path: "progressi", label: "Progressi", icon: ProgressIcon, component: ProgressScreen },
  {
    id: "settings",
    path: "impostazioni",
    label: "Impostazioni",
    icon: SettingsIcon,
    component: SettingsScreen,
  },
] as const satisfies readonly ScreenDef[];

export type ScreenId = (typeof SCREENS)[number]["id"];

/** The screen for a hash path; an unknown or empty path opens the first screen. */
export function screenForPath(path: string): ScreenDef {
  return SCREENS.find((s) => s.path === path) ?? SCREENS[0];
}
