import { createContext, useContext } from 'react';

export const WhatsAppSocketContext = createContext(null);

export function useWhatsAppSocket() {
  const ctx = useContext(WhatsAppSocketContext);
  if (!ctx) {
    throw new Error('useWhatsAppSocket must be used within a WhatsAppSocketProvider');
  }
  return ctx;
}
