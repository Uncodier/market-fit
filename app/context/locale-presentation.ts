'use client';

import { createContext } from 'react';

// Keep the presentation boundary independent of auth and the message catalog.
export const LocalePresentationReady = createContext(false);