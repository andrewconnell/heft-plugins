import { createContext } from "react";

/** The plugin whose page this is, so that events deep in its text can name it. */
export const PluginSlug = createContext("");
