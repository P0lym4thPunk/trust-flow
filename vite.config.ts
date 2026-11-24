import { cloudflare } from '@cloudflare/vite-plugin';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import {defineConfig} from 'vite';

export default defineConfig(() => {
  const isNodeExpressServer = process.env.TRUSTFLOW_NODE_SERVER === '1';

  return {
    plugins: [
      react(),
      tailwindcss(),
      ...(isNodeExpressServer ? [] : [cloudflare()]),
    ],
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
        '@solana-program/system': path.resolve(import.meta.dirname, 'src/lib/shims/solana-system-shim.ts'),
        '@base-org/account': path.resolve(import.meta.dirname, 'src/lib/shims/base-account-shim.ts'),
        '@walletconnect/jsonrpc-http-connection': path.resolve(import.meta.dirname, 'src/lib/shims/walletconnect-http-shim.ts'),
      },
    },
    server: {
      host: '0.0.0.0',
      port: 3000,
      allowedHosts: true as const,
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
