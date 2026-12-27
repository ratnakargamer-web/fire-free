// Fire Free — WebRTC Voice Chat (Mic ON/OFF, Teammate Mute, Noise Suppression)
window.FireFreeVoice = (() => {
  const ICE_CONFIG = {
    iceServers: [
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: 'stun:stun1.l.google.com:19302' }
    ]
  };

  let wsRef = null;
  let myId = null;
  let localStream = null;
  let micEnabled = false;
  let speakerMuted = false;
  const peers = new Map();
  const mutedPeers = new Set();
  let onPeersChange = null;

  function notify() {
    if (onPeersChange) {
      onPeersChange([...peers.entries()].map(([id, p]) => ({
        id,
        name: p.name || 'Teammate',
        muted: mutedPeers.has(id)
      })));
    }
  }

  async function ensureMic() {
    if (localStream) return localStream;
    localStream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      video: false
    });
    localStream.getAudioTracks().forEach((t) => { t.enabled = micEnabled; });
    return localStream;
  }

  function createPeer(peerId, name) {
    if (peers.has(peerId)) return peers.get(peerId);
    const pc = new RTCPeerConnection(ICE_CONFIG);
    const audioEl = document.createElement('audio');
    audioEl.autoplay = true;
    audioEl.playsInline = true;
    audioEl.muted = speakerMuted || mutedPeers.has(peerId);

    const entry = { pc, audioEl, name: name || 'Teammate' };
    peers.set(peerId, entry);

    if (localStream) localStream.getTracks().forEach((t) => pc.addTrack(t, localStream));
    pc.ontrack = (ev) => {
      if (audioEl.srcObject !== ev.streams[0]) {
        audioEl.srcObject = ev.streams[0];
        audioEl.play().catch(() => {});
      }
    };
    pc.onicecandidate = (ev) => {
      if (ev.candidate && wsRef && wsRef.readyState === 1) {
        wsRef.send(JSON.stringify({ type: 'rtc_signal', targetId: peerId, signal: { candidate: ev.candidate } }));
      }
    };
    pc.onconnectionstatechange = () => {
      if (['failed', 'closed', 'disconnected'].includes(pc.connectionState)) closePeer(peerId);
    };
    notify();
    return entry;
  }

  function closePeer(peerId) {
    const entry = peers.get(peerId);
    if (!entry) return;
    entry.pc.close();
    entry.audioEl.srcObject = null;
    peers.delete(peerId);
    notify();
  }

  async function callPeer(peerId, name) {
    if (!wsRef || wsRef.readyState !== 1 || !peerId || peerId === myId || peers.has(peerId)) return;
    if (myId && myId < peerId) return;
    try {
      await ensureMic();
      const entry = createPeer(peerId, name);
      const offer = await entry.pc.createOffer();
      await entry.pc.setLocalDescription(offer);
      wsRef.send(JSON.stringify({ type: 'rtc_signal', targetId: peerId, signal: { sdp: entry.pc.localDescription } }));
    } catch (err) {
      console.warn('Voice call error:', err.message);
    }
  }

  async function handleSignal(fromId, fromName, signal) {
    if (!wsRef || wsRef.readyState !== 1) return;
    try {
      const entry = createPeer(fromId, fromName);
      if (signal.sdp) {
        await entry.pc.setRemoteDescription(new RTCSessionDescription(signal.sdp));
        if (signal.sdp.type === 'offer') {
          if (micEnabled) await ensureMic();
          if (localStream && entry.pc.getSenders().length === 0) {
            localStream.getTracks().forEach((t) => entry.pc.addTrack(t, localStream));
          }
          const answer = await entry.pc.createAnswer();
          await entry.pc.setLocalDescription(answer);
          wsRef.send(JSON.stringify({ type: 'rtc_signal', targetId: fromId, signal: { sdp: entry.pc.localDescription } }));
        }
      } else if (signal.candidate) {
        await entry.pc.addIceCandidate(new RTCIceCandidate(signal.candidate));
      }
    } catch (err) {
      console.warn('Voice signal error:', err.message);
    }
  }

  function attach(ws, id, listener) {
    wsRef = ws;
    myId = id;
    onPeersChange = listener || null;
  }

  function syncPlayers(players) {
    const humanIds = new Set(players.filter((p) => !p.isBot && p.id !== myId).map((p) => p.id));
    for (const p of players) {
      if (!p.isBot && p.id !== myId) callPeer(p.id, p.name);
    }
    for (const peerId of [...peers.keys()]) {
      if (!humanIds.has(peerId)) closePeer(peerId);
    }
  }

  async function toggleMic() {
    try {
      await ensureMic();
      micEnabled = !micEnabled;
      localStream.getAudioTracks().forEach((t) => { t.enabled = micEnabled; });
      return micEnabled;
    } catch {
      alert('Microphone permission denied! Please allow microphone access.');
      micEnabled = false;
      return false;
    }
  }

  function toggleSpeakerMute() {
    speakerMuted = !speakerMuted;
    for (const [id, entry] of peers.entries()) {
      entry.audioEl.muted = speakerMuted || mutedPeers.has(id);
    }
    return speakerMuted;
  }

  function togglePeerMute(peerId) {
    if (mutedPeers.has(peerId)) mutedPeers.delete(peerId);
    else mutedPeers.add(peerId);
    const entry = peers.get(peerId);
    if (entry) entry.audioEl.muted = speakerMuted || mutedPeers.has(peerId);
    notify();
  }

  function stop() {
    for (const peerId of [...peers.keys()]) closePeer(peerId);
    if (localStream) {
      localStream.getTracks().forEach((t) => t.stop());
      localStream = null;
    }
    micEnabled = false;
    wsRef = null;
    myId = null;
  }

  return {
    attach, handleSignal, syncPlayers, toggleMic, toggleSpeakerMute, togglePeerMute, stop,
    isMicOn: () => micEnabled, isSpeakerMuted: () => speakerMuted
  };
})();
