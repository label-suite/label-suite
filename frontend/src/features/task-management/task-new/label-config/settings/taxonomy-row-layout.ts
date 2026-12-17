/**
 * Whether label tree rows may wrap (task-settings-edit review finding 3).
 * New Task leaves it off and keeps its one-line rows; the settings tab, whose
 * panel is narrower, turns it on through `LabelSettingsPanel`'s `wrapTreeRows`.
 */
import { createContext } from "react";

/** True lets a row keep the name's minimum width and wrap the id and buttons. */
export const TaxonomyRowWrapContext = createContext(false);
