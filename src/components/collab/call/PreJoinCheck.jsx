import { PreJoin } from '@livekit/components-react'
import '@livekit/components-styles'
import toast from 'react-hot-toast'

/**
 * The device check before a call connects — LiveKit's PreJoin: camera
 * preview, microphone level, and which camera / microphone to use (the choice
 * is remembered in this browser). Both start off; you turn on what you want.
 *
 * The name comes from your account, so PreJoin's name box is hidden and its
 * "name required" rule is switched off. Loaded only when a call is opened.
 */
export default function PreJoinCheck({ name, onJoin }) {
  return (
    <div data-lk-theme="default" className="kashi-prejoin rounded-card overflow-hidden">
      <style>{`.kashi-prejoin .lk-prejoin{padding:0;gap:12px;width:100%;max-width:none}`
        + `.kashi-prejoin .lk-prejoin #username{display:none}`
        + `.kashi-prejoin .lk-username-container{max-width:none}`
        + `.kashi-prejoin .lk-video-container{border-radius:var(--radius-card,12px)}`
        + `.kashi-prejoin .lk-join-button{width:100%}`}</style>
      <PreJoin
        defaults={{ username: name || 'Me', videoEnabled: false, audioEnabled: false }}
        onValidate={() => true}
        onSubmit={(choices) => onJoin({
          audioEnabled: !!choices.audioEnabled, videoEnabled: !!choices.videoEnabled,
          audioDeviceId: choices.audioDeviceId || null, videoDeviceId: choices.videoDeviceId || null,
        })}
        onError={(e) => toast.error(e?.message
          ? `Camera or microphone problem: ${e.message}. You can still join and turn them on later.`
          : 'Could not use your camera or microphone. You can still join and turn them on later.', { id: 'prejoin-device', duration: 8000 })}
        joinLabel="Join now"
        micLabel="Microphone"
        camLabel="Camera"
        userLabel="Your name"
      />
    </div>
  )
}
