// Voice input (push-to-talk with a local whisper.cpp).

// One file the user may choose to download. Nothing is fetched until the user clicks Download.
export interface VoiceAsset {
  id: 'whisper-cli' | 'model';
  label: string;
  url: string;
  bytes: number;
  sha1?: string;
  sha256?: string;
  fileName: string;
}

export const WHISPER_RELEASE_TAG = 'b5454';

export const WHISPER_CLI_ASSET: VoiceAsset = {
  id: 'whisper-cli',
  label: `whisper.cpp ${WHISPER_RELEASE_TAG} for Windows x64 (speech recognition program)`,
  url: `https://github.com/ggml-org/whisper.cpp/releases/download/${WHISPER_RELEASE_TAG}/whisper-bin-x64.zip`,
  bytes: 8_928_640,
  // The SHA-256 GitHub shows for this release asset.
  sha256: '6ba69e3482d7826214f90a6a9c84ca07782aec1e1d0c6a7c30c994fd5d816ccb',
  fileName: 'whisper-bin-x64.zip',
};

export const WHISPER_MODEL_ASSET: VoiceAsset = {
  id: 'model',
  label: 'ggml-base.en.bin (English speech model, "base")',
  url: 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.en.bin',
  bytes: 147_964_211,
  // SHA-1 from the whisper.cpp models README; SHA-256 is the hash Hugging Face lists for the file
  sha1: '137c40403d78fd54d454da0f9bd998f78703390c',
  sha256: 'a03779c86df3323075f5e796cb2ce5029f00ec8869eee3fdfb897afe36c6d002',
  fileName: 'ggml-base.en.bin',
};

export const VOICE_ASSETS: readonly VoiceAsset[] = [WHISPER_CLI_ASSET, WHISPER_MODEL_ASSET];

export type VoiceSetupState =
  'not_installed' | 'downloading' | 'extracting' | 'ready' | 'error' | 'unsupported';

export interface VoiceDownloadProgress {
  assetId: VoiceAsset['id'];
  received: number;
  total: number;
}

export interface VoiceSetupStatus {
  state: VoiceSetupState;
  message: string;
  error?: string;
  progress?: VoiceDownloadProgress[];
  ready: boolean;
}

export type TranscribeResult = { ok: true; text: string } | { ok: false; error: string };

export function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
}

/** sample sentence for the "Test voice" button (spoken locally, never sent anywhere) */
export const TEST_VOICE_SENTENCE = 'Hello, this is my voice. I will keep you updated on my work.';
