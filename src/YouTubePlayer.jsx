import React, {useEffect, useRef, useState} from 'react';

let loading;
function playerAPI() {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (!loading) {
    loading = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      const previous = window.onYouTubeIframeAPIReady;
      const finish = () => {
        clearTimeout(timer);
        window.onYouTubeIframeAPIReady = previous;
        if (window.YT?.Player) resolve(window.YT);
        else {
          script.remove();
          loading = null;
          reject(new Error('YouTube controls could not load.'));
        }
      };
      const timer = setTimeout(finish, 15000);
      window.onYouTubeIframeAPIReady = () => { finish(); previous?.(); };
      script.src = 'https://www.youtube.com/iframe_api';
      script.referrerPolicy = 'strict-origin-when-cross-origin';
      script.onerror = finish;
      document.head.appendChild(script);
    });
  }
  return loading;
}

// Expose the same transport operations as the source video element. YouTube
// owns the playback clock, including pauses, buffering and native controls.
export default function YouTubePlayer({id, videoRef, ...props}) {
  const host = useRef(null);
  const latest = useRef(props);
  latest.current = props;
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const node = host.current;
    let player, disposed = false, ready = false, lastDuration = 0;
    const fail = message => {
      if (disposed) return;
      ready = false;
      videoRef.current = null;
      latest.current.setPlaying(false);
      setError(message);
    };
    const timeout = setTimeout(() => fail('YouTube did not respond. Check your connection.'), 20000);
    const duration = () => {
      const value = player.getDuration();
      if (value > 0 && value !== lastDuration) {
        lastDuration = value;
        latest.current.onMeta(value);
      }
    };
    const sync = () => {
      if (!ready || disposed) return;
      duration();
      latest.current.setTime(player.getCurrentTime() || 0);
    };
    const events = {
      onReady({target}) {
        if (disposed) return;
        clearTimeout(timeout);
        player = target;
        ready = true;
        setError('');
        const transport = {
          get currentTime() { return player.getCurrentTime() || 0; },
          set currentTime(value) { player.seekTo(value, true); },
          set volume(value) { player.setVolume(Math.round(value * 100)); },
          set muted(value) { if (value) player.mute(); else player.unMute(); },
          set playbackRate(value) { player.setPlaybackRate(value); },
          play() { player.playVideo(); },
          pause() { player.pauseVideo(); }
        };
        videoRef.current = transport;
        const {vol, muted, rate, time} = latest.current;
        transport.volume = vol;
        transport.muted = muted;
        transport.playbackRate = rate;
        if (time > 0) transport.currentTime = time;
        duration();
      },
      onStateChange({data}) {
        if (disposed || !ready) return;
        sync();
        if (data === 1) latest.current.setPlaying(true);
        if ([0, 2, 5, -1].includes(data)) latest.current.setPlaying(false);
      },
      onPlaybackRateChange({data}) {
        if (!disposed && ready) latest.current.setRate(data);
      },
      onAutoplayBlocked() {
        if (disposed) return;
        latest.current.setPlaying(false);
        latest.current.notify('Press Play inside the YouTube video to start.');
      },
      onError({data}) {
        clearTimeout(timeout);
        fail([101,150].includes(data) ? 'This video cannot play outside YouTube.' :
          data === 100 ? 'This video is private or unavailable.' :
          'YouTube playback is unavailable (error '+data+').');
      }
    };
    playerAPI().then(YT => {
      if (disposed) return;
      // Let the API own only this iframe. React owns the stable parent.
      const frame = document.createElement('iframe');
      frame.title = 'YouTube source player';
      frame.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
      frame.allowFullscreen = true;
      frame.referrerPolicy = 'strict-origin-when-cross-origin';
      const params = new URLSearchParams({enablejsapi:'1', origin:location.origin, playsinline:'1'});
      frame.src = 'https://www.youtube-nocookie.com/embed/'+id+'?'+params;
      node.replaceChildren(frame);
      player = new YT.Player(frame, {events});
    }).catch(() => {
      clearTimeout(timeout);
      fail('YouTube could not load. Check your connection.');
    });
    return () => {
      disposed = true;
      clearTimeout(timeout);
      videoRef.current = null;
      player?.destroy();
      node.replaceChildren();
    };
  }, [id, retry, videoRef]);

  return <>
    <div className="yt-source" ref={host} hidden={!!error}/>
    {error && <div className="yt-play-error" role="alert">
      <span>{error}</span>
      <button onClick={() => {setError(''); setRetry(n => n + 1);}}>Retry</button>
      <a target="_blank" rel="noreferrer" href={'https://www.youtube.com/watch?v='+id}>Open on YouTube</a>
    </div>}
  </>;
}
