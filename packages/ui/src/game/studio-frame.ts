'use client';

import { createContext } from 'react';

/**
 * True inside a lab studio frame (owner decision 13–14.12.2026: one lab theme, chosen once by the
 * student, applies to every lab). Scenes inside it take the studio look, so the 3D view follows the
 * dark or light lab palette together with the panels around it.
 */
export const StudioFrameContext = createContext(false);
