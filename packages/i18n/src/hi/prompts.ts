import type { PromptId, PromptText } from '../types';

/**
 * Hindi prompt templates. Polite "आप" form, everyday words, no jargon, never blaming.
 * The speaker voice is female ("सुन रही हूँ"). `{var}` placeholders are filled by the dialog.
 * Reviewed by: nobody yet. Needs native-speaker and ASHA-trainer review before launch.
 */
export const hindiPrompts: Record<PromptId, PromptText> = {
  screen_home: {
    long: 'नमस्ते {name}। आज की लिस्ट, विज़िट लिखना, या मेरा पैसा। बताइए, क्या करना है?',
    short: 'बताइए, क्या करना है?',
  },
  screen_due_list: {
    long: 'यह आज की लिस्ट है। किसी का नाम बोलकर विज़िट शुरू कर सकती हैं।',
    short: 'यह आज की लिस्ट है।',
  },
  due_list_intro: { long: 'आज {count} घर जाना है।', short: 'आज {count} घर।' },
  due_list_empty: { long: 'आज की लिस्ट खाली है।', short: 'आज की लिस्ट खाली है।' },
  screen_record_visit: {
    long: 'विज़िट लिखनी है। किसकी विज़िट है, नाम और बीपी वगैरह बोलिए।',
    short: 'किसकी विज़िट है?',
  },
  ask_who: { long: 'किसकी विज़िट लिखनी है? नाम बताइए।', short: 'किसकी विज़िट?' },
  disambiguate: {
    long: 'इस नाम की {count} महिलाएँ हैं: {names}। कौन सी? पहली, दूसरी, या गाँव का नाम बताइए।',
    short: 'कौन सी? {names}',
  },
  beneficiary_not_found: {
    long: 'यह नाम लिस्ट में नहीं मिला। नाम दोबारा बताइए।',
    short: 'नाम नहीं मिला। दोबारा बताइए।',
  },
  ask_pregnancyMonths: {
    long: '{name} को कितने महीने हुए हैं?',
    short: 'कितने महीने?',
  },
  ask_bp: { long: '{name} का बीपी कितना था?', short: 'बीपी कितना था?' },
  ask_weightKg: { long: '{name} का वज़न कितना था?', short: 'वज़न कितना था?' },
  ask_ageDays: { long: '{name} कितने दिन का है?', short: 'कितने दिन का?' },
  ask_ageMonths: { long: '{name} कितने महीने का है?', short: 'कितने महीने का?' },
  ask_feedingWell: {
    long: '{name} ठीक से दूध पी रहा है?',
    short: 'दूध ठीक से पी रहा है?',
  },
  consent_ask: {
    long: '{name} को बता दीजिए कि उनकी जानकारी सिर्फ़ उनकी देखभाल के लिए लिखी जाएगी, और एएनएम देख सकती हैं। क्या वे सहमत हैं?',
    short: '{name} सहमत हैं?',
  },
  consent_recorded: { long: 'सहमति लिख ली।', short: 'सहमति लिख ली।' },
  consent_declined: {
    long: 'ठीक है, इनकी जानकारी नहीं लिखेंगे।',
    short: 'ठीक है, नहीं लिखेंगे।',
  },
  confirm_readback: { long: '{name}: {summary}। सही है?', short: '{name}: {summary}। सही है?' },
  ask_what_wrong: {
    long: 'क्या बदलना है? जैसे बोलिए: वज़न 54।',
    short: 'क्या बदलना है?',
  },
  corrected: { long: 'ठीक है, बदल दिया।', short: 'बदल दिया।' },
  saved: { long: 'लिख लिया।', short: 'लिख लिया।' },
  saved_offline: {
    long: 'लिख लिया। नेटवर्क आने पर भेज देंगे।',
    short: 'लिख लिया। नेटवर्क आने पर भेजेंगे।',
  },
  danger_detected: {
    long: 'यह खतरे का संकेत है। एएनएम को सूचित कर दिया है।',
    short: 'खतरे का संकेत। एएनएम को सूचित किया।',
  },
  danger_urgent_offline: {
    long: 'यह खतरे का संकेत है। नेटवर्क आते ही एएनएम को सूचना जाएगी। अभी ज़रूरी हो तो एएनएम को फ़ोन करें।',
    short: 'खतरे का संकेत। अभी एएनएम को फ़ोन करें।',
  },
  undone: { long: 'पिछली विज़िट हटा दी।', short: 'हटा दी।' },
  undo_nothing: { long: 'हटाने के लिए कुछ नहीं है।', short: 'कुछ नहीं हटाना।' },
  emergency_calling: {
    long: '108 को कॉल लग रहा है। स्क्रीन पर लिखी बातें पढ़कर बताएँ।',
    short: '108 को कॉल लग रहा है।',
  },
  emergency_patient_set: {
    long: '{name} के लिए इमरजेंसी भेज दी है।',
    short: '{name} के लिए इमरजेंसी भेजी।',
  },
  incentives_summary: {
    long: 'इस महीने अब तक आपका {amount} रुपये बना है।',
    short: 'इस महीने {amount} रुपये।',
  },
  incentives_loading: { long: 'आपका हिसाब देख रही हूँ।', short: 'हिसाब देख रही हूँ।' },
  repair_reask: {
    long: 'ठीक से सुनाई नहीं दिया, दोबारा बोलिए।',
    short: 'सुनाई नहीं दिया, दोबारा बोलिए।',
  },
  repair_choices: {
    long: 'विज़िट लिखनी है, आज की लिस्ट सुननी है, या इमरजेंसी?',
    short: 'विज़िट, लिस्ट, या इमरजेंसी?',
  },
  repair_call_anm: { long: 'क्या एएनएम को फ़ोन लगाऊँ?', short: 'एएनएम को फ़ोन लगाऊँ?' },
  help_idle: {
    long: 'यहाँ से आप आज की लिस्ट सुन सकती हैं, विज़िट लिख सकती हैं, या अपना पैसा देख सकती हैं। बोलिए: आज की लिस्ट, विज़िट लिखो, या मेरा पैसा।',
    short: 'बोलिए: आज की लिस्ट, विज़िट लिखो, या मेरा पैसा।',
  },
  help_collecting: {
    long: 'मैं विज़िट की जानकारी पूछ रही हूँ। जो पूछूँ, बोलकर बताइए। गलती हो तो बोलिए: पिछला बदलो।',
    short: 'जो पूछूँ, बोलकर बताइए। गलती हो तो: पिछला बदलो।',
  },
  help_confirming: {
    long: 'मैंने जो समझा वह पढ़कर सुनाया। सही हो तो बोलिए: हाँ। कुछ गलत हो तो बोलिए: नहीं, वज़न 54।',
    short: 'सही हो तो: हाँ। गलत हो तो: नहीं, वज़न 54।',
  },
  help_undo_window: {
    long: 'विज़िट लिख ली गई है। गलत लगे तो दस सेकंड में बोलिए: पिछला बदलो।',
    short: 'गलत लगे तो बोलिए: पिछला बदलो।',
  },
  help_saved: {
    long: 'विज़िट लिखी जा चुकी है। नई विज़िट के लिए बोलिए: विज़िट लिखो।',
    short: 'नई विज़िट के लिए बोलिए: विज़िट लिखो।',
  },
  help_emergency: {
    long: '108 पर कॉल लग चुका है। मरीज़ का नाम बता सकती हैं। होम जाने के लिए बोलिए: होम।',
    short: 'मरीज़ का नाम बताइए। होम जाने के लिए: होम।',
  },
  help_onboarding: {
    long: 'बड़े माइक के बटन को दबाकर बोलिए। जब चुप होंगी, मैं समझ जाऊँगी।',
    short: 'माइक दबाकर बोलिए।',
  },
  onboarding_greet: {
    long: 'नमस्ते {name}। मैं आशा साथी हूँ, आपकी सहायक।',
    short: 'नमस्ते {name}।',
  },
  onboarding_mic: {
    long: 'बोलने के लिए बड़े माइक के बटन को दबाइए। जब आप चुप होंगी, मैं समझ जाऊँगी।',
    short: 'बोलने के लिए माइक दबाइए।',
  },
  onboarding_practice: {
    long: 'एक बार बोलकर देखिए: मेरा नाम {name} है।',
    short: 'बोलिए: मेरा नाम {name} है।',
  },
  onboarding_done: { long: 'बहुत अच्छा! अब शुरू करते हैं।', short: 'बहुत अच्छा!' },
  went_home: { long: 'होम पर हैं।', short: 'होम।' },
  went_back: { long: 'ठीक है, पीछे आ गए।', short: 'पीछे।' },
  stopped: { long: 'ठीक है, रुक गई।', short: 'रुक गई।' },
  slower_ok: { long: 'ठीक है, अब धीरे बोलूँगी।', short: 'अब धीरे बोलूँगी।' },
  quiet_on: {
    long: 'धीरे मोड चालू। निजी बातें स्क्रीन पर दिखेंगी, बोलकर नहीं सुनाऊँगी।',
    short: 'धीरे मोड चालू।',
  },
  quiet_off: { long: 'धीरे मोड बंद।', short: 'धीरे मोड बंद।' },
  full_guidance_on: { long: 'ठीक है, अब पूरा बताऊँगी।', short: 'अब पूरा बताऊँगी।' },
  nothing_to_repeat: { long: 'दोहराने के लिए कुछ नहीं है।', short: 'कुछ नहीं दोहराना।' },
  listening: { long: 'बोलिए, मैं सुन रही हूँ।', short: 'बोलिए।' },
};
