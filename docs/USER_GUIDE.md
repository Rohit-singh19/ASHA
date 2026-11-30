# ASHA Saathi — User Guide

Welcome to the **ASHA Saathi** user manual. ASHA Saathi is a voice-first, offline-ready digital assistant specifically engineered for Accredited Social Health Activists (ASHAs), Auxiliary Nurse Midwives (ANMs), and public health Programme Administrators across rural and semi-urban India.

---

## Table of Contents
1. [Overview & Target Users](#1-overview--target-users)
2. [Role 1: ASHA Field Worker (Mobile Web / PWA)](#2-role-1-asha-field-worker-mobile-web--pwa)
   - [2.1 First-Time Setup & Onboarding](#21-first-time-setup--onboarding)
   - [2.2 Home Screen & Daily Due List](#22-home-screen--daily-due-list)
   - [2.3 Conducting a Voice-First Visit](#23-conducting-a-voice-first-visit)
   - [2.4 Clinical Review, Confirmation & 10-Second Undo](#24-clinical-review-confirmation--10-second-undo)
   - [2.5 Offline Operation & Outbox Synchronization](#25-offline-operation--outbox-synchronization)
   - [2.6 Emergency SOS System](#26-emergency-sos-system)
   - [2.7 Incentive Tracking (Money Tab)](#27-incentive-tracking-money-tab)
   - [2.8 Audio & Profile Settings](#28-audio--profile-settings)
3. [Role 2: ANM Health Supervisor (ANM Dashboard)](#3-role-2-anm-health-supervisor-anm-dashboard)
   - [3.1 Real-Time Triage Queue & SLA Waiting Times](#31-real-time-triage-queue--sla-waiting-times)
   - [3.2 Handling & Resolving Alerts](#32-handling--resolving-alerts)
   - [3.3 Beneficiary Health History & Clinical Trajectory Charts](#33-beneficiary-health-history--clinical-trajectory-charts)
   - [3.4 Low-Confidence Visit Review Queue](#34-low-confidence-visit-review-queue)
   - [3.5 Supervising Village ASHAs](#35-supervising-village-ashas)
4. [Role 3: Programme Administrator (Admin Console)](#4-role-3-programme-administrator-admin-console)
   - [4.1 Security PIN Gate](#41-security-pin-gate)
   - [4.2 AI Model Registry Management](#42-ai-model-registry-management)
   - [4.3 Routing Policies & Policy Simulator](#43-routing-policies--policy-simulator)
   - [4.4 Decision Logs & Auditability](#44-decision-logs--auditability)
   - [4.5 Usage, Cost & Latency Analytics](#45-usage-cost--latency-analytics)
   - [4.6 System Configuration & Version Rollbacks](#46-system-configuration--version-rollbacks)
   - [4.7 Safety & Clinical Protocols](#47-safety--clinical-protocols)
   - [4.8 DPDP 2023 Compliant Audit Log](#48-dpdp-2023-compliant-audit-log)
5. [Troubleshooting & FAQs](#5-troubleshooting--faqs)

---

## 1. Overview & Target Users

ASHA Saathi serves three distinct personas within the public healthcare hierarchy:

| Persona | Primary Goal | Environment & Constraints | Primary Interface |
|---|---|---|---|
| **ASHA Worker** *(Field)* | Record home visits, identify high-risk mothers/babies, register emergencies, track government incentives. | Low-end Android smartphones, bright sunlight, noisy households, intermittent or absent cellular connectivity, preference for spoken voice over typing. | Voice-First Mobile PWA (`/app`) |
| **ANM** *(Sub-Centre / PHC)* | Triage incoming danger alerts, supervise village coverage, review low-confidence records, trigger clinical interventions. | Sub-Centre desktop or tablet, busy clinic, high-stakes decisions requiring quick situational awareness. | Real-Time Triage Dashboard (`/dashboard`) |
| **Programme Admin** *(District / State)* | Configure speech/AI providers, manage data residency & privacy policies, audit clinical rules, monitor budgets. | District health office workstation. | Admin Console (`/admin`) |

---

## 2. Role 1: ASHA Field Worker (Mobile Web / PWA)

### 2.1 First-Time Setup & Onboarding
1. **Accessing the App**: Open the browser on your phone and navigate to `http://localhost:3000` (or your health sub-centre domain).
2. **Demo Sign-In**: On the sign-in screen, tap your name (e.g., **Rekha Kumari**).
3. **Microphone Permission**: When prompted by your browser, tap **Allow** for microphone access.
4. **Offline Installation (PWA)**: Tap your browser menu (three dots) and select **"Add to Home Screen"** or **"Install App"**. The app shell, voice detection models, and sound packs will download for complete offline availability.
5. **Welcome Walkthrough**: A brief greeting in Hindi/Marathi introduces the large mic button, safe color codings, and audio feedback.

---

### 2.2 Home Screen & Daily Due List
The home screen is stripped of clutter and designed around a single thumb:
- **Central Action**: A massive, raised **Microphone Button** sits in the bottom tab bar.
- **Today's Summary Card**: Displays:
  - **Completed visits today** (green badge).
  - **Remaining homes due** (amber badge).
- **Navigation Tabs**:
  1. **Home (घर)**: Main voice trigger and summary.
  2. **Due List (सूची)**: List of mothers and infants due for checkups.
  3. **Money (पैसे)**: Completed tasks and earned incentives.
  4. **Settings (सेटिंग्स)**: Voice options and language preference.
  5. **Emergency SOS (आपातकाल)**: Always accessible in the top header.

#### Using the Due List
- Tap the **Due List** tab to view scheduled visits grouped by priority.
- Each beneficiary card shows:
  - Beneficiary Name (e.g., *Geeta Kumari*)
  - Household Landmark (e.g., *Near primary school*)
  - Visit Type (*7th Month ANC*, *Newborn Day 3*, *Child Immunization*)
- Tapping any card opens the visit screen directly with the beneficiary pre-selected.

---

### 2.3 Conducting a Voice-First Visit

#### Step 1: Initiating a Visit
You can start a visit in two ways:
1. **Spoken Intent**: Tap the mic button and simply speak:  
   > *"गीता कुमारी सात महीने बीपी 150/100 वज़न 60 किलो पैर में सूजन है"*  
   > *(Geeta Kumari, 7 months pregnant, BP 150/100, weight 60 kg, has swelling in feet)*
2. **From Due List**: Tap the woman's name in the Due List, then tap the mic button.

#### Step 2: The Conversational Dialog
- **Visual Waveform**: When the app is listening, an animated blue wave ripples on screen. Even in brief pauses, the wave stays active so you know the phone is still listening.
- **Silero Voice Activity Detection (VAD)**: The phone automatically detects when you stop speaking. You do not need to tap stop—simply finish your sentence.
- **Slot Filling Chips**: Above the chat, picture cards and chips immediately light up as numbers and observations are extracted:
  - **Month**: `7th Month`
  - **BP**: `150 / 100 mmHg` (highlights in red/amber if elevated)
  - **Weight**: `60.0 kg`
  - **Swelling**: `Yes (हाँ)`
- **Missing Information Prompts**: If any required reading is missing, the assistant speaks a gentle follow-up question:
  - *"क्या पैरों में सूजन है?" (Is there any swelling?)*
  - Two large touch targets appear: **हाँ (Yes)** and **नहीं (No)**. You can tap either button or speak your answer.
- **Typing Alternative ("बोल नहीं पा रहे? लिखें")**: In loud places or during noisy village gatherings, tap the text toggle at the bottom to type numbers or words using a simplified numeric/text input.

---

### 2.4 Clinical Review, Confirmation & 10-Second Undo

1. **Audio Read-Back**: Once all fields are captured, ASHA Saathi reads back the visit summary in natural Hindi/Marathi:
   > *"गीता कुमारी: सातवां महीना, बीपी 150/100, वज़न 60 किलो, सूजन है। क्या यह सही है?"*
2. **Confirmation**:
   - Speak *"हाँ, सही है"* or tap the green **Save (दर्ज करें)** button.
3. **Danger Warnings**:
   - If severe readings are detected (e.g., BP >= 140/90 or bleeding), a full-screen amber/red alert appears instantly.
   - The phone gives an audio prompt: *"खतरे का संकेत: बीपी बहुत ज़्यादा है। एएनएम दीदी को सूचित किया जा रहा है।"*
4. **The 10-Second Undo Window ("पिछला बदलो")**:
   - After saving, a persistent floating banner stays on screen for **10 seconds**.
   - If you made an error, tap **"पिछला बदलो" (Undo)**. The visit is immediately recalled and held locally on the phone before transmitting to the server.

---

### 2.5 Offline Operation & Outbox Synchronization

ASHA Saathi is built **offline-first**:
- **Zero Network Guarantee**: You can complete 20 visits in a remote hamlet without mobile signal. Every record is stored instantly in the phone's encrypted browser storage (IndexedDB).
- **Deterministic Danger Offline**: Clinical danger evaluations run directly inside the phone browser code. High BP or severe symptoms will trigger immediate on-screen warnings even with airplane mode active.
- **Sync Badge**:
  - A small pill at the top right indicates sync status:
    - **Green "Synced"**: All records have reached the Sub-Centre server.
    - **Amber "Pending (N)"**: `N` visits waiting for network connectivity.
  - Tapping the badge opens the **Outbox Drawer**, showing individual records and the last synchronization timestamp.
- **Automatic Background Sync**: As soon as your phone catches 2G/3G/4G or Wi-Fi, the outbox automatically batches and transmits pending visits with exponential backoff.

---

### 2.6 Emergency SOS System
- **SOS Button**: Located in the top corner of every screen with a prominent red cross.
- **Use Case**: Postpartum hemorrhage, maternal convulsions, acute neonatal respiratory distress, accident.
- **One-Tap Trigger**:
  1. Tap **Emergency (आपातकाल)**.
  2. Select beneficiary name or "Unknown / Other".
  3. Speak or tap the primary emergency sign (*रक्तस्राव / Bleeding*, *दौरे / Fits*, *बेहोशी / Unconscious*).
  4. Enter landmark (e.g., *"कुएं के पास वाला घर"*).
  5. Tap **Send SOS**: An instant high-priority alert is broadcast to the ANM dashboard. A direct phone dialer button allows an immediate 1-tap phone call to the supervisor.

---

### 2.7 Incentive Tracking (Money Tab)
- Tap the **Money (पैसे)** tab to monitor your financial incentives under National Health Mission schemes (JSY, PMSMA, etc.):
  - **Earned This Month (इस महीने की कमाई)**: Total verified Rupees (e.g., ₹2,450).
  - **Pending Verification**: Tasks submitted awaiting ANM sign-off.
  - **Task Breakdown**:
    - Full Antenatal Care Package (4 ANC visits + TT + IFA)
    - Institutional Delivery Assistance
    - Complete Newborn Home Visits (HBNC days 1, 3, 7, 14, 21, 28, 42)
    - Full Immunization at 1 Year

---

### 2.8 Audio & Profile Settings
Under the **Settings (सेटिंग्स)** tab:
- **Language**: Switch between **हिंदी (Hindi)**, **मराठी (Marathi)**, and **English**.
- **Voice Length (प्रॉम्प्ट लंबाई)**:
  - *Full Prompts*: Ideal for new ASHAs (detailed step-by-step instructions).
  - *Short Prompts*: Concise audio cues for experienced workers.
- **Quiet Mode (शांत मोड)**:
  - When enabled, confidential readings (BP values, incentives) are displayed on-screen only and not spoken aloud over the phone speaker.
- **Speech Rate**: Adjust voice speed (0.8x, 1.0x, 1.2x).

---

## 3. Role 2: ANM Health Supervisor (ANM Dashboard)

The ANM dashboard (`/dashboard`) provides sub-centre auxiliary nurse midwives with comprehensive clinical oversight.

### 3.1 Real-Time Triage Queue & SLA Waiting Times
- **Connection Indicator**: A green pulsating dot in the header confirms **"Live"** Server-Sent Events (SSE). If connectivity flickers, it gracefully falls back to 30-second polling.
- **Audio Chime & Tab Counter**: When an urgent danger alert arrives, a soft audio earcon sounds and the browser tab title updates with `(1) Urgent Alert`.
- **Triage Sorting Order**:
  1. **Red "Urgent" Alerts**: Fits, bleeding, severe pre-eclampsia (BP >= 140/90 + swelling).
  2. **Amber "Danger" Alerts**: High BP, newborn feeding issues, high fever.
  3. **Waiting Time SLA**: Alerts are sorted by waiting time. Any urgent alert unaddressed past **15 minutes** (or routine alert past **60 minutes**) is visually marked as **"Late"**.

---

### 3.2 Handling & Resolving Alerts
Each triage card presents all necessary clinical context directly on the surface:
- Beneficiary Name, Age, Village, and Landmark.
- Reporting ASHA Worker name and phone contact.
- Exact extracted readings triggering the alert (e.g., `Systolic: 152`, `Diastolic: 98`, `Swelling: Yes`).
- Elapsed time since field observation.

#### Actions:
1. **Call ASHA / Patient**: Tap the phone icon to immediately initiate a cellular call.
2. **Mark Handled**: Click **"Mark handled"** once intervention (referral, home visit, emergency transport) is arranged.
   - *Optimistic UI*: The card immediately moves out of triage. If network failure occurs, it returns with a clear notification.

---

### 3.3 Beneficiary Health History & Clinical Trajectory Charts
Clicking any beneficiary's name opens the **Clinical Drawer**:
- **Longitudinal Blood Pressure Chart**:
  - Displays systolic and diastolic progression across all visits.
  - Draws the benchmark **140/90 mmHg clinical threshold line** to highlight chronic hypertension vs pregnancy-induced pre-eclampsia.
- **Maternal Weight Gain Chart**:
  - Tracks monthly gestational weight progression against expected curves.
- **Accessible Table View**: A one-click toggle switches any chart to a high-contrast tabular format for screen readers or low-vision users.

---

### 3.4 Low-Confidence Visit Review Queue
Located in the **"To Review" (पुनरावलोकन)** tab:
- Lists visits recorded where automated speech recognition or extraction confidence fell below the safety threshold (< 70%).
- The ANM can inspect the raw transcript, verify extracted numbers against audio notes, and either approve or edit the record before it permanently enters the health register.

---

### 3.5 Supervising Village ASHAs
Under the **ASHAs** tab:
- Overview of all assigned ASHA workers across designated villages.
- Today's completed visit counts vs due lists.
- Sync health: Identifies any ASHA whose device has not synced within the last 24 hours.

---

## 4. Role 3: Programme Administrator (Admin Console)

The Admin Console (`/admin`) allows Chief Medical Officers (CMOs) and technical administrators to govern models, routing, data privacy, and clinical safety.

### 4.1 Security PIN Gate
- Accessing any administrative view requires entering the **Admin PIN**.
- The PIN session is held in memory for the active browser tab only, preventing unauthorized changes on shared clinic workstations.

---

### 4.2 AI Model Registry Management
Under the **Models** tab, administrators govern all AI capabilities:
- **Speech-to-Text (STT)**:
  - `stt-browser-webspeech`: Client-side browser recognition (Keyless, low latency).
  - `stt-whispercpp-server`: Private self-hosted whisper.cpp server (`npm run docker:up:ai`).
  - `stt-whispercpp-wasm`: On-device offline WASM model.
  - `stt-indic-server`: Self-hosted IndicConformer for 22 regional languages.
  - `stt-wispr`: Cloud-tier high-accuracy code-mixed ASR.
- **Conversation (NLU / Chat)**:
  - `conv-rules`: Zero-dependency, offline deterministic extraction state machine.
  - `conv-gemini`: Google Gemini adapter (`gemini-3.1-flash-lite`) for complex turn resolution.
  - `conv-claude`: Anthropic Claude fallback.
- **Text-to-Speech (TTS)**:
  - `tts-audio-pack`: High-quality human voice audio recordings.
  - `tts-browser`: Standard device speech synthesis.
- **Security & Secret Storage**:
  - Model API keys are encrypted at rest using **AES-256-GCM** via `APP_SECRET`. Keys are never displayed in the UI once saved.

---

### 4.3 Routing Policies & Policy Simulator
ASHA Saathi features a dynamic routing engine governed by four presets:

| Routing Preset | Behavior & Priorities |
|---|---|
| **Privacy First** | Strictly forbids any cloud transfer. Excludes any model with `dataLeavesInfrastructure: true`. Uses local rules and self-hosted whisper/IndicConformer. |
| **Cost Saver** | Maximizes free and keyless models. Employs deterministic rules first; escalates to cloud LLMs only on low confidence. |
| **Best Accuracy** | Prioritizes cloud speech and modern LLM extractors for optimal code-mixed recognition. |
| **Low Network** | Routes exclusively to on-device models (Web Speech, offline WASM, local rules). |

#### The Interactive Policy Simulator:
- Test routing decisions before saving: select language, network status (offline, 2G, 4G, Wi-Fi), capability, and intent.
- View the winning model, evaluated priority rules, and the complete list of rejected alternatives with exact rejection reasons.

---

### 4.4 Decision Logs & Auditability
- Under the **Decisions** tab, view an immutable stream of real-time routing decisions made by the engine:
  - Timestamp, capability, intent, and chosen preset.
  - Primary model selected and fallback chains.
  - Execution attempts and duration.
  - Human-readable reason strings (e.g., *"Matched rule stt-whisper-regional (Cost saver); model is healthy and within budget"*).

---

### 4.5 Usage, Cost & Latency Analytics
The **Usage** tab offers deep observability:
- Audio minutes processed and token counts per model.
- Estimated expenditure in INR (₹) against configured daily budget caps (`providerBudgets`).
- Model latency percentiles (p50, p95) and circuit breaker statuses (open/closed/trial).

---

### 4.6 System Configuration & Version Rollbacks
The **Settings** tab governs global operating parameters:
- **VAD Parameters**: Silence threshold, minimum speech duration, end-of-speech pause (default 1.5s).
- **Outbox Limits**: Maximum batch size (default 200 items).
- **District Cloud Permissions**: Toggle `districtAllowsCloud` to establish legally binding data residency per district.
- **Version History**: Every configuration change is saved as a new version. Administrators can inspect previous snapshots and execute an immediate one-click rollback.

---

### 4.7 Safety & Clinical Protocols
The **Safety** tab enforces medical governance:
- **Clinical Review Status**: Clearly displays the sign-off state (e.g., `CLINICAL_REVIEW_STATUS = 'unreviewed'`).
- **Threshold Inspector**: Documents all hardcoded physiological limits (e.g., Systolic >= 140, Diastolic >= 90).
- **Separation of Concerns**: Verifies that LLMs are strictly quarantined to text extraction and conversational phrasing, while clinical danger evaluation is executed exclusively by deterministic code.

---

### 4.8 DPDP 2023 Compliant Audit Log
The **Audit Log** tab records administrative and supervisory events in accordance with the *Digital Personal Data Protection Act, 2023*:
- Tracks actor ID, action type, target entity, and timestamp.
- **Zero Health Leakage**: All logs strictly redact clinical field values, biometric readings, and transcripts. Only entity IDs and schema keys are recorded.

---

## 5. Troubleshooting & FAQs

### Q1: The microphone wave does not appear when tapping the mic.
- **Check Permissions**: Ensure the browser has permission to access the microphone. In Chrome, tap the padlock icon next to the URL > **Permissions** > **Microphone** > **Allow**.
- **Alternative**: Tap **"बोल नहीं पा रहे? लिखें"** to switch to keypad entry immediately.

### Q2: How do I know if my visits were uploaded?
- Look at the sync badge at the top right of the phone screen. If it says **"Synced"** with a green checkmark, the sub-centre server has acknowledged all records. If it shows **"Pending (N)"**, the records are safely stored on the phone and will transmit as soon as connectivity resumes.

### Q3: What happens if an ASHA enters an incorrect blood pressure reading?
- During the visit, the assistant reads back the recorded numbers. If an error is noticed, simply say *"नहीं, बदलो"* or tap **No**.
- If the visit was already saved, tap the **"पिछला बदलो" (Undo)** banner within 10 seconds to reopen and amend the record.

### Q4: Can Google or cloud AI providers see patient health details?
- Under the **Privacy First** preset or when `districtAllowsCloud: false`, no health audio or transcripts ever leave your infrastructure.
- Even when cloud LLMs are enabled, raw audio is never sent to LLMs, and danger signs are computed solely on your own servers and devices using deterministic rules.
