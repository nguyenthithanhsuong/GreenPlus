"use client";

import { createContext } from "react";

/** Prevent page-level navigation from duplicating the shared Customer header. */
export const CustomerShellContext = createContext(false);
