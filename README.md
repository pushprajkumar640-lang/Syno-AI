# SYNO AI — Personal Voice Assistant (Android, iOS & Web)

SYNO AI is a fast, personal voice assistant supporting **Hindi, English, and Hinglish** with streaming Gemini responses, sentence-by-sentence voice playback, foreground **"Hey SYNO"** wake-word activation, and **100% local device chat history**.

No database. No Supabase/Firebase. No login or signup. No cloud chat history.

---

## Project Structure

```text
.
├── server.ts            # Secure Node.js + Express backend (Gemini API + rate limiting)
├── src/                 # Live web preview (React + Vite + Tailwind)
└── mobile/              # React Native + Expo mobile app (Android & iOS)
    ├── App.tsx
    ├── app.json
    ├── eas.json
    ├── package.json
    └── src/
        ├── components/  # SynoOrb, Waveform
        ├── hooks/       # useSynoVoice (native STT, TTS, foreground wake word)
        ├── screens/     # VoiceScreen, ChatScreen, SettingsScreen
        ├── services/    # api.ts (streaming XHR SSE), storage.ts (AsyncStorage)
        └── utils/       # language.ts (Hindi/English/Hinglish & wake-word parser)
```

---

## Security & Backend

- **API keys stay strictly on the server**: `GEMINI_API_KEY` is read from `process.env.GEMINI_API_KEY` inside `server.ts`. Never add Gemini keys to `mobile/`.
- **Rate limiting**: Built-in sliding-window in-memory rate limiter (`30 req/min` on `/api/chat/stream`, `20 req/min` on `/api/tts` per IP) returning `429` with `Retry-After`.
- **Request validation**: Message length caps, allowlisted response modes (`quick`, `normal`, `detailed`) and languages, bounded history replay, and `512kb` JSON body cap.
- **Models used**:
  - `gemini-3.5-flash-lite` (Quick: `thinking_level: "minimal"`, Normal: `thinking_level: "low"`) for ultra-fast voice responses
  - `gemini-helium` (Detailed: `thinking_level: "low"`) for thorough explanations
  - `gemini-3.8-flash-lite-tts` (optional Natural AI Voice endpoint `/api/tts` on `v1beta`)

### Run the Backend Locally

```bash
npm install
cp .env.example .env
# Add your real GEMINI_API_KEY to .env
npm run dev
```

For production:

```bash
npm run build
NODE_ENV=production npm start
```

---

## Foreground "Hey SYNO" Wake Word & Mobile OS Restrictions

- **How it works**: When **Hey SYNO** is enabled, the app continuously runs native speech recognition **while open in the foreground** (`AppState === "active"` / visible tab). Saying `"Hey SYNO"` triggers a chime and starts listening automatically. Saying `"Hey SYNO, kal mausam kaisa rahega"` in one breath executes immediately.
- **OS Limitation (Important)**: Standard Android and iOS apps **cannot** run unrestricted always-on background speech recognition because both operating systems suspend background microphone capture to protect privacy and battery life.
- SYNO automatically pauses wake-word listening when minimized or locked, and provides the large **manual glowing orb microphone button** as a reliable instant fallback.
- For true low-power background/locked-screen wake words on production mobile apps, integrate a dedicated on-device DSP wake-word SDK (e.g., Picovoice Porcupine) with a visible Android Foreground Service notification (still subject to iOS restrictions).

---

## Running the React Native + Expo App (`mobile/`)

> **Important**: `expo-speech-recognition` requires a **native development build** (not standard Expo Go) because it registers native Android/iOS speech APIs.

### 1. Install Dependencies

```bash
cd mobile
npm install
cp .env.example .env
```

Set `EXPO_PUBLIC_API_BASE_URL` in `mobile/.env` to your deployed backend URL (or your computer's local LAN IP, e.g. `http://192.168.1.10:3000`, when testing on a physical phone over Wi-Fi).

### 2. Type-Check the Mobile App

```bash
cd mobile
npm run typecheck
```

### 3. Run Locally (Development Build)

**Android (emulator or USB device):**

```bash
npx expo prebuild --platform android
npm run android
```

**iOS (macOS with Xcode required):**

```bash
npx expo prebuild --platform ios
npm run ios
```

---

## Building an Android APK (EAS Build)

1. Install EAS CLI and log in:

```bash
npm install -g eas-cli
eas login
```

2. Configure the project once inside `mobile/`:

```bash
cd mobile
eas build:configure
```

3. Build an installable **APK** for direct Android testing:

```bash
eas build --platform android --profile preview
```

4. Download the `.apk` link printed by EAS and install it on any Android phone.

For Google Play Store submission (`.aab`):

```bash
eas build --platform android --profile production
```

---

## Building for iOS (EAS Build)

> Requires an **Apple Developer Account** ($99/year) for physical devices and TestFlight. Free simulator builds can be run locally on macOS.

**iOS Simulator build (no physical device signing required):**

```bash
cd mobile
eas build --platform ios --profile development
```

**Physical iPhone / TestFlight / App Store build:**

```bash
cd mobile
eas build --platform ios --profile production
eas submit --platform ios
```

---

## Local Testing Checklist

- **Permissions**: Verify Android `RECORD_AUDIO` and iOS microphone + speech recognition prompts appear and deny gracefully with an inline message.
- **Languages**: Speak short queries in Hindi (`नमस्ते, आज कैसा दिन है?`), English (`Give me 2 focus tips`), and Hinglish (`Mujhe ek quick joke sunao`).
- **Interruptions**: Tap the glowing orb while SYNO is speaking to immediately interrupt voice playback and start your next question.
- **Hey SYNO**: Enable Wake Word in the header or Settings while the app is open; say `"Hey SYNO"` and verify listening starts automatically, then verify it pauses when the app is sent to background.
- **Controls**: Test **Stop**, **Pause**, **Resume**, **Mute voice**, **Speaking speed**, **Hindi/English voice picker**, **New conversation**, **Copy**, and **Clear**.
- **Offline / Rate Limit**: Turn off Wi-Fi or exceed 30 req/min and confirm clear error and Retry handling.
"# Syno-AI" 
