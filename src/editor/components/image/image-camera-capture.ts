import { cameraFlipIcon, cameraIcon } from '../../../icons';
import { escapeAttr, escapeHtml } from '../../../utils';

type CameraFacing = 'environment' | 'user';
type CameraStreamOutcome = 'started' | 'failed' | 'unsupported' | 'superseded';

export interface ActiveCamera {
  deviceId: string;
  facing: CameraFacing | null;
}

export interface CameraDevice {
  deviceId: string;
  label: string;
}

export type CameraSwitchTarget =
  | { kind: 'facing'; facing: CameraFacing }
  | { kind: 'device'; deviceId: string; label: string };

type LegacyCameraNavigator = Navigator & {
  getUserMedia?: (
    constraints: MediaStreamConstraints,
    successCallback: (stream: MediaStream) => void,
    errorCallback: (error: unknown) => void,
  ) => void;
  webkitGetUserMedia?: (
    constraints: MediaStreamConstraints,
    successCallback: (stream: MediaStream) => void,
    errorCallback: (error: unknown) => void,
  ) => void;
};

const CAMERA_FACING_LABELS: Record<CameraFacing, string> = {
  environment: 'rear',
  user: 'front',
};

export function openImageCameraCapture(app: HTMLElement, options: {
  title: string;
  filenamePrefix: string;
  onCapture: (file: File) => void | Promise<void>;
}): void {
  closeImageCameraCapture();
  const modal = document.createElement('div');
  modal.className = 'modal-root image-camera-modal-root';
  modal.innerHTML = `
    <div class="modal-overlay" data-camera-close="true"></div>
    <section class="modal-panel image-camera-modal" role="dialog" aria-modal="true" aria-label="${escapeAttr(options.title)}">
      <div class="image-camera-header">
        <h3>${escapeHtml(options.title)}</h3>
        <button type="button" class="ghost image-camera-close" data-camera-close="true">Close</button>
      </div>
      <video class="image-camera-video" autoplay playsinline muted></video>
      <div class="image-camera-status muted" data-camera-status>Starting camera...</div>
      <div class="image-camera-actions">
        <button type="button" class="ghost image-camera-flip-button" data-camera-flip hidden disabled>${cameraFlipIcon()}<span>Flip</span></button>
        <button type="button" class="image-camera-capture-button" data-camera-capture disabled>${cameraIcon()}<span>Capture</span></button>
        <button type="button" class="ghost" data-camera-close="true">Cancel</button>
      </div>
    </section>
  `;
  app.appendChild(modal);

  const video = modal.querySelector<HTMLVideoElement>('.image-camera-video');
  const status = modal.querySelector<HTMLElement>('[data-camera-status]');
  const captureButton = modal.querySelector<HTMLButtonElement>('[data-camera-capture]');
  const flipButton = modal.querySelector<HTMLButtonElement>('[data-camera-flip]');
  const setStatus = (text: string) => {
    if (status) status.textContent = text;
  };
  let stream: MediaStream | null = null;
  let activeCamera: ActiveCamera | null = null;
  let cameras: CameraDevice[] = [];
  // Facings that were asked for and did not exist, e.g. a desktop whose webcams all report "user".
  // Once a facing is known to be missing, switching cycles through devices instead.
  const missingFacings = new Set<CameraFacing>();
  // Each stream request gets a generation so a slow permission prompt or camera switch that
  // resolves after a newer request (or after the modal closes) releases its tracks instead of winning.
  let streamGeneration = 0;

  const stopStream = () => {
    stream?.getTracks().forEach((track) => track.stop());
    stream = null;
    if (video) video.srcObject = null;
  };

  const close = () => {
    streamGeneration += 1;
    stopStream();
    modal.remove();
  };

  const setControlsBusy = (busy: boolean) => {
    if (captureButton) captureButton.disabled = busy;
    if (flipButton) flipButton.disabled = busy;
  };

  const updateFlipButton = () => {
    if (!flipButton) return;
    const target = activeCamera ? resolveCameraSwitchTarget(activeCamera, cameras, missingFacings) : null;
    flipButton.hidden = !target;
    if (!target) return;
    const label = `Switch to ${describeCameraTarget(target)}`;
    flipButton.setAttribute('aria-label', label);
    flipButton.title = label;
  };

  const startStream = (constraints: MediaTrackConstraints): Promise<CameraStreamOutcome> => {
    const generation = ++streamGeneration;
    const request = requestCameraStream({ video: constraints, audio: false });
    if (!request) return Promise.resolve('unsupported');
    return request.then(
      async (cameraStream) => {
        if (generation !== streamGeneration || !modal.isConnected) {
          cameraStream.getTracks().forEach((track) => track.stop());
          return 'superseded';
        }
        stream = cameraStream;
        activeCamera = readActiveCamera(cameraStream);
        if (video) {
          video.srcObject = cameraStream;
          video.dataset.cameraFacing = activeCamera.facing ?? 'unknown';
        }
        cameras = await listCameraDevices();
        updateFlipButton();
        return 'started';
      },
      () => (generation === streamGeneration ? 'failed' : 'superseded'),
    );
  };

  const switchCamera = async (previous: ActiveCamera): Promise<string | null> => {
    let target = resolveCameraSwitchTarget(previous, cameras, missingFacings);
    let missingFacing: CameraFacing | null = null;
    while (target) {
      const outcome = await startStream(toCameraConstraints(target));
      if (outcome === 'superseded') return null;
      if (outcome === 'started') {
        const using = activeCamera ? findCameraLabel(cameras, activeCamera.deviceId) : '';
        if (missingFacing) return `No ${CAMERA_FACING_LABELS[missingFacing]} camera is available. ${using ? `Using ${using}.` : 'Switched cameras.'}`;
        return target.kind === 'device' && using ? `Using ${using}.` : 'Camera ready.';
      }
      if (outcome === 'unsupported' || target.kind === 'device') break;
      missingFacing = target.facing;
      missingFacings.add(target.facing);
      target = resolveCameraSwitchTarget(previous, cameras, missingFacings);
    }
    const restored = await startStream(previous.deviceId
      ? { deviceId: { exact: previous.deviceId } }
      : { facingMode: { ideal: previous.facing ?? 'environment' } });
    if (restored === 'superseded') return null;
    if (restored !== 'started') return describeCameraFailure(restored);
    return missingFacing ? `No ${CAMERA_FACING_LABELS[missingFacing]} camera is available.` : 'Could not switch cameras.';
  };

  modal.addEventListener('click', (event) => {
    const target = event.target as HTMLElement | null;
    if (target?.closest('[data-camera-close="true"]')) {
      close();
    }
  });

  flipButton?.addEventListener('click', () => {
    if (!activeCamera) return;
    const previous = activeCamera;
    setControlsBusy(true);
    setStatus('Switching cameras...');
    // Mobile browsers generally refuse to open a second camera while one is live.
    stopStream();
    void switchCamera(previous).then((message) => {
      if (message === null || !modal.isConnected) return;
      setStatus(message);
      setControlsBusy(!stream);
    });
  });

  captureButton?.addEventListener('click', () => {
    if (!video || !video.videoWidth || !video.videoHeight) return;
    setControlsBusy(true);
    setStatus('Capturing image...');
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      setStatus('Could not capture image.');
      setControlsBusy(false);
      return;
    }
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    canvas.toBlob((blob) => {
      if (!blob) {
        setStatus('Could not capture image.');
        setControlsBusy(false);
        return;
      }
      const file = new File([blob], `${options.filenamePrefix}-${formatCameraTimestamp(new Date())}.jpg`, { type: 'image/jpeg' });
      void Promise.resolve(options.onCapture(file))
        .then(close)
        .catch((error) => {
          console.error('Camera capture failed', error);
          setStatus(`Could not add captured image: ${error instanceof Error ? error.message : String(error)}`);
          if (modal.isConnected) setControlsBusy(false);
        });
    }, 'image/jpeg', 0.9);
  });

  if (!video) {
    setStatus('Camera is unavailable in this browser.');
    return;
  }

  void startStream({ facingMode: { ideal: 'environment' } }).then((outcome) => {
    if (outcome === 'superseded') return;
    if (outcome === 'started') {
      setControlsBusy(false);
      setStatus('Camera ready.');
      return;
    }
    setStatus(describeCameraFailure(outcome));
  });
}

function describeCameraFailure(outcome: 'failed' | 'unsupported'): string {
  return outcome === 'unsupported'
    ? 'Camera is unavailable in this browser.'
    : 'Camera permission was denied or unavailable.';
}

/**
 * Picks the camera the flip control moves to. Cameras that report a facing flip between front and
 * rear; otherwise (or once the opposite facing is known to be missing) it steps to the next device.
 */
export function resolveCameraSwitchTarget(
  active: ActiveCamera,
  cameras: readonly CameraDevice[],
  missingFacings: ReadonlySet<CameraFacing>,
): CameraSwitchTarget | null {
  if (cameras.length < 2) return null;
  if (active.facing) {
    const opposite: CameraFacing = active.facing === 'user' ? 'environment' : 'user';
    if (!missingFacings.has(opposite)) return { kind: 'facing', facing: opposite };
  }
  const activeIndex = cameras.findIndex((camera) => camera.deviceId === active.deviceId);
  const next = cameras[(activeIndex + 1) % cameras.length]!;
  if (next.deviceId === active.deviceId) return null;
  return { kind: 'device', deviceId: next.deviceId, label: next.label };
}

function describeCameraTarget(target: CameraSwitchTarget): string {
  if (target.kind === 'facing') return `${CAMERA_FACING_LABELS[target.facing]} camera`;
  return target.label || 'next camera';
}

function toCameraConstraints(target: CameraSwitchTarget): MediaTrackConstraints {
  return target.kind === 'facing'
    ? { facingMode: { exact: target.facing } }
    : { deviceId: { exact: target.deviceId } };
}

function findCameraLabel(cameras: readonly CameraDevice[], deviceId: string): string {
  return cameras.find((camera) => camera.deviceId === deviceId)?.label ?? '';
}

function readActiveCamera(stream: MediaStream): ActiveCamera {
  const settings = stream.getVideoTracks()[0]?.getSettings();
  const facingMode = settings?.facingMode;
  return {
    deviceId: settings?.deviceId ?? '',
    facing: facingMode === 'user' || facingMode === 'environment' ? facingMode : null,
  };
}

async function listCameraDevices(): Promise<CameraDevice[]> {
  if (!navigator.mediaDevices?.enumerateDevices) return [];
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    return devices
      .filter((device) => device.kind === 'videoinput')
      .map((device) => ({ deviceId: device.deviceId, label: device.label }));
  } catch {
    return [];
  }
}

function requestCameraStream(constraints: MediaStreamConstraints): Promise<MediaStream> | null {
  if (navigator.mediaDevices?.getUserMedia) {
    return navigator.mediaDevices.getUserMedia(constraints);
  }
  const legacyNavigator = navigator as LegacyCameraNavigator;
  const getUserMedia = legacyNavigator.getUserMedia || legacyNavigator.webkitGetUserMedia;
  if (!getUserMedia) {
    return null;
  }
  return new Promise((resolve, reject) => {
    getUserMedia.call(navigator, constraints, resolve, reject);
  });
}

function closeImageCameraCapture(): void {
  document.querySelectorAll<HTMLElement>('.image-camera-modal-root').forEach((modal) => {
    modal.querySelectorAll<HTMLVideoElement>('video').forEach((video) => {
      const stream = video.srcObject instanceof MediaStream ? video.srcObject : null;
      stream?.getTracks().forEach((track) => track.stop());
    });
    modal.remove();
  });
}

function formatCameraTimestamp(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
}
