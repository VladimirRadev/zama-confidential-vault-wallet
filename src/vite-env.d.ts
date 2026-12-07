/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_SEPOLIA_RPC_URL?: string;
  readonly VITE_RELAYER_URL?: string;
  readonly VITE_FHE_SINGLE_THREAD?: string;
}
interface ImportMeta {
  readonly env: ImportMetaEnv;
}
