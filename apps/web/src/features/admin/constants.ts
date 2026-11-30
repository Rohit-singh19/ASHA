import type { ReactNode } from 'react';

export interface LanguageInfo {
  code: string;
  name: string;
  native: string;
  region: string;
}

export const LANGUAGE_REGISTRY: Record<string, LanguageInfo> = {
  hi: { code: 'hi', name: 'Hindi', native: 'हिन्दी', region: 'North & Central India' },
  bn: { code: 'bn', name: 'Bengali', native: 'বাংলা', region: 'West Bengal & Tripura' },
  mr: { code: 'mr', name: 'Marathi', native: 'मराठी', region: 'Maharashtra' },
  te: { code: 'te', name: 'Telugu', native: 'తెలుగు', region: 'Andhra Pradesh & Telangana' },
  ta: { code: 'ta', name: 'Tamil', native: 'தமிழ்', region: 'Tamil Nadu' },
  gu: { code: 'gu', name: 'Gujarati', native: 'ગુજરાતી', region: 'Gujarat' },
  kn: { code: 'kn', name: 'Kannada', native: 'ಕನ್ನಡ', region: 'Karnataka' },
  or: { code: 'or', name: 'Odia', native: 'ଓଡ଼ିଆ', region: 'Odisha' },
  ml: { code: 'ml', name: 'Malayalam', native: 'മലയാളം', region: 'Kerala' },
  pa: { code: 'pa', name: 'Punjabi', native: 'ਪੰਜਾਬੀ', region: 'Punjab' },
  as: { code: 'as', name: 'Assamese', native: 'অসমীয়া', region: 'Assam' },
  en: { code: 'en', name: 'English', native: 'English', region: 'Pan-India / Clinical Vocabulary' },
  '*': { code: '*', name: 'Universal', native: 'बहुभाषी (Multilingual)', region: 'All Indian Dialects' },
};

export interface ModelPurposeInfo {
  summary: string;
  role: string;
  privacyNote: string;
}

export const MODEL_METADATA: Record<string, ModelPurposeInfo> = {
  'stt-indicconformer': {
    summary: 'IIT Madras AI4Bharat regional speech ASR. State-of-the-art for Indian accents.',
    role: 'Primary self-hosted speech recognizer for high-accuracy regional Indian voice transcription during village rounds.',
    privacyNote: '100% On-Premise: Audio stays strictly inside your local hospital or district server.',
  },
  'stt-whispercpp-server': {
    summary: 'Optimized C++ Whisper engine running in local Docker container.',
    role: 'Local speech transcription with quantized weights for rapid on-premise execution.',
    privacyNote: 'Zero Cloud Transmission: Fully air-gapped transcription pipeline for complete patient privacy.',
  },
  'stt-whispercpp-wasm': {
    summary: 'WebAssembly Whisper engine running directly on the ASHA worker’s mobile device.',
    role: 'Offline speech recognition for deep rural visits where mobile signal is completely absent.',
    privacyNote: 'Edge Local: Audio is processed inside browser memory and never transmitted over the network.',
  },
  'stt-browser-webspeech': {
    summary: 'Native browser speech recognition provided by Android Chrome.',
    role: 'Instant zero-configuration speech recognition for pilot devices and supervisors.',
    privacyNote: 'Third-party Transit: Audio is sent to Google browser cloud servers for processing.',
  },
  'stt-wispr': {
    summary: 'Wispr Flow low-latency cloud speech recognition API.',
    role: 'Ultra-fast transcription fallback when district internet bandwidth is plentiful.',
    privacyNote: 'Cloud API: Transmits audio to Wispr endpoints. Requires district cloud authorization.',
  },
  'stt-bhashini': {
    summary: 'National Language Translation Mission (NLTM) Government of India speech engine.',
    role: 'Official Indian national language platform supporting 22 scheduled languages.',
    privacyNote: 'Govt Cloud API: Transmits audio to MeitY Bhashini endpoints.',
  },
  'conv-rules': {
    summary: 'Deterministic clinical triage & danger-sign evaluation rules.',
    role: 'Evaluates critical maternal and infant danger signs (e.g., severe preeclampsia, sepsis) instantly.',
    privacyNote: 'Zero Hallucination & Local: Runs entirely in memory with no external data transmission.',
  },
  'conv-gemini': {
    summary: 'Google Gemini multimodal LLM for clinical extraction & summarization.',
    role: 'Parses complex natural-language visit dialogues and converts them into structured health records.',
    privacyNote: 'Cloud LLM: Sends conversational text (never audio) to Google AI Studio endpoints.',
  },
  'tts-browser': {
    summary: 'Device-native Web Speech Synthesis engine.',
    role: 'Reads out clinical prompts and alerts in the health worker’s selected device language.',
    privacyNote: 'Local Synthesis: Generated directly on device with zero latency and zero data transfer.',
  },
  'tts-bhashini': {
    summary: 'Bhashini Indian text-to-speech voice generator.',
    role: 'Provides authentic, natural regional voice guidance in Indian languages.',
    privacyNote: 'Govt Cloud API: Synthesizes voice audio from MeitY Bhashini cloud services.',
  },
};

export const CLINICAL_CONTEXT = {
  privacyWhy:
    'Frontline health data includes sensitive maternal health records, pregnancy outcomes, and pediatric vitals. Under the Digital Personal Data Protection (DPDP) Act and Ayushman Bharat Digital Mission (ABDM) standards, on-premise processing safeguards patient identity and clinical records against unauthorized external leakage.',
  multilingualWhy:
    'ASHA community health workers across India conduct home visits in over a dozen regional languages, frequently mixing clinical English loanwords ("BP", "Sugar", "Injection", "Vaccine") with local mother tongues. Multi-language speech models ensure accurate symptom capture without requiring ASHAs to type on touch keyboards.',
  routingWhy:
    'The dynamic router checks the ASHA worker’s language, network quality (good, poor, or offline), and privacy policy to select the ideal engine, automatically falling back to offline or on-premise engines when network connectivity drops.',
};
