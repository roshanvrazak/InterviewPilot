import logging
from google import genai
from google.genai import types
from app.config import settings

logger = logging.getLogger(__name__)

class GeminiSessionManager:
    def __init__(self):
        key = settings.GOOGLE_API_KEY
        masked_key = f"{key[:4]}...{key[-4:]}" if key else "MISSING"
        logger.info(f"Initializing GeminiSessionManager with API key: {masked_key}")
        # SDK 3.x defaults to API v1, but the Live API is only served on v1beta
        self.client = genai.Client(
            api_key=settings.GOOGLE_API_KEY,
            http_options=types.HttpOptions(api_version="v1beta"),
        )
        # Native-audio model is the one with bidiGenerateContent (Live API) access
        self.model = "gemini-2.5-flash-native-audio-preview-09-2025"

    async def connect(self, system_prompt: str, voice_name: str = "Kore"):
        config = types.LiveConnectConfig(
            response_modalities=["AUDIO"],
            system_instruction=types.Content(parts=[types.Part(text=system_prompt)]),
            speech_config=types.SpeechConfig(
                voice_config=types.VoiceConfig(
                    prebuilt_voice_config=types.PrebuiltVoiceConfig(voice_name=voice_name)
                )
            ),
            realtime_input_config=types.RealtimeInputConfig(
                automatic_activity_detection=types.AutomaticActivityDetection(disabled=True)
            ),
            input_audio_transcription=types.AudioTranscriptionConfig(),
            output_audio_transcription=types.AudioTranscriptionConfig(),
        )
        return self.client.aio.live.connect(model=self.model, config=config)

    async def check_connectivity(self) -> bool:
        try:
            # Attempt to fetch model metadata to verify API key and model access
            self.client.models.get(model=self.model)
            return True
        except Exception as e:
            # Log the error if needed
            return False
