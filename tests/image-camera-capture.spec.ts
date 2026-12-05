import { expect, test, type Page } from '@playwright/test';

interface FakeCamera {
  label: string;
  facing?: 'user' | 'environment';
}

// Replaces the browser camera with canvas streams from fake devices. Facing-mode and device-id
// constraints resolve against those devices the way a browser would, and each stream's track
// reports the facing (if any) and device id of the device it came from.
async function openCameraWithFakeDevices(page: Page, fakeCameras: FakeCamera[]): Promise<void> {
  await page.addInitScript((devices: FakeCamera[]) => {
    const requests: unknown[] = [];
    const liveTracks: MediaStreamTrack[] = [];
    Object.assign(window, { __cameraRequests: requests, __cameraLiveTracks: liveTracks });
    const deviceIdOf = (device: FakeCamera) => `fake-id-${device.label}`;
    const pickDevice = (video: MediaTrackConstraints): FakeCamera | undefined => {
      const deviceId = video.deviceId as { exact?: string } | undefined;
      if (deviceId?.exact) return devices.find((device) => deviceIdOf(device) === deviceId.exact);
      const facingMode = video.facingMode as { exact?: string; ideal?: string };
      if (facingMode.exact) return devices.find((device) => device.facing === facingMode.exact);
      return devices.find((device) => device.facing === facingMode.ideal) ?? devices[0];
    };
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        enumerateDevices: async () => devices.map((device) => ({ kind: 'videoinput', deviceId: deviceIdOf(device), label: device.label })),
        getUserMedia: async (constraints: MediaStreamConstraints) => {
          requests.push(constraints.video);
          const device = pickDevice(constraints.video as MediaTrackConstraints);
          if (!device) {
            throw new DOMException('No matching camera', 'OverconstrainedError');
          }
          const canvas = document.createElement('canvas');
          canvas.width = 64;
          canvas.height = 48;
          canvas.getContext('2d')!.fillRect(0, 0, 64, 48);
          const stream = canvas.captureStream();
          const track = stream.getVideoTracks()[0]!;
          track.getSettings = () => ({ deviceId: deviceIdOf(device), ...(device.facing ? { facingMode: device.facing } : {}) });
          liveTracks.push(track);
          return stream;
        },
      },
    });
  }, fakeCameras);
  await page.goto('/');
  await page.getByRole('button', { name: 'Raw', exact: true }).click();
  await page.locator('#rawEditor').fill(`---
hvy_version: 0.1
---

<!--hvy: {"id":"camera-flip"}-->
#! Camera Flip

 <!--hvy:image {"id":"camera-image"}-->
`);
  await page.getByRole('button', { name: 'Apply' }).click();
  await page.getByRole('button', { name: 'Basic' }).click();
  await page.locator('.editor-block-passive', { hasText: 'No image' }).click();
  await page.locator('[data-action="image-take-photo"]').click();
  await expect(page.locator('[data-camera-status]')).toHaveText('Camera ready.');
}

function liveTrackDeviceIds(page: Page): Promise<unknown[]> {
  return page.evaluate(() => (window as unknown as { __cameraLiveTracks: MediaStreamTrack[] }).__cameraLiveTracks
    .filter((track) => track.readyState === 'live')
    .map((track) => track.getSettings().deviceId));
}

test('phone: before rear camera, flip, after front camera is live and mirrored; flip again returns to rear', async ({ page }) => {
  test.setTimeout(5000);
  await openCameraWithFakeDevices(page, [{ label: 'Fake Back', facing: 'environment' }, { label: 'Fake Front', facing: 'user' }]);
  const video = page.locator('.image-camera-video');
  await expect(video).toHaveAttribute('data-camera-facing', 'environment');
  expect(await liveTrackDeviceIds(page)).toEqual(['fake-id-Fake Back']);

  await page.getByRole('button', { name: 'Switch to front camera' }).click();

  await expect(video).toHaveAttribute('data-camera-facing', 'user');
  await expect(page.locator('[data-camera-status]')).toHaveText('Camera ready.');
  expect(await liveTrackDeviceIds(page)).toEqual(['fake-id-Fake Front']);
  expect(await video.evaluate((element) => getComputedStyle(element).transform)).toBe('matrix(-1, 0, 0, 1, 0, 0)');
  await expect(page.getByRole('button', { name: 'Capture' })).toBeEnabled();

  await page.getByRole('button', { name: 'Switch to rear camera' }).click();

  await expect(video).toHaveAttribute('data-camera-facing', 'environment');
  expect(await liveTrackDeviceIds(page)).toEqual(['fake-id-Fake Back']);
  expect(await page.evaluate(() => (window as unknown as { __cameraRequests: unknown[] }).__cameraRequests)).toEqual([
    { facingMode: { ideal: 'environment' } },
    { facingMode: { exact: 'user' } },
    { facingMode: { exact: 'environment' } },
  ]);
});

test('desktop webcams without a facing: flip cycles through devices by id', async ({ page }) => {
  test.setTimeout(5000);
  await openCameraWithFakeDevices(page, [{ label: 'Fake Webcam A' }, { label: 'Fake Webcam B' }]);
  const video = page.locator('.image-camera-video');
  await expect(video).toHaveAttribute('data-camera-facing', 'unknown');
  expect(await liveTrackDeviceIds(page)).toEqual(['fake-id-Fake Webcam A']);

  await page.getByRole('button', { name: 'Switch to Fake Webcam B' }).click();

  await expect(page.locator('[data-camera-status]')).toHaveText('Using Fake Webcam B.');
  expect(await liveTrackDeviceIds(page)).toEqual(['fake-id-Fake Webcam B']);
  expect(await video.evaluate((element) => getComputedStyle(element).transform)).toBe('none');

  await page.getByRole('button', { name: 'Switch to Fake Webcam A' }).click();

  await expect(page.locator('[data-camera-status]')).toHaveText('Using Fake Webcam A.');
  expect(await liveTrackDeviceIds(page)).toEqual(['fake-id-Fake Webcam A']);
});

test('desktop webcams that all face the user: flip falls through to the next device and stops asking for rear', async ({ page }) => {
  test.setTimeout(5000);
  await openCameraWithFakeDevices(page, [{ label: 'Fake Webcam A', facing: 'user' }, { label: 'Fake Webcam B', facing: 'user' }]);

  await page.getByRole('button', { name: 'Switch to rear camera' }).click();

  await expect(page.locator('[data-camera-status]')).toHaveText('No rear camera is available. Using Fake Webcam B.');
  expect(await liveTrackDeviceIds(page)).toEqual(['fake-id-Fake Webcam B']);
  await expect(page.getByRole('button', { name: 'Capture' })).toBeEnabled();

  await page.getByRole('button', { name: 'Switch to Fake Webcam A' }).click();

  await expect(page.locator('[data-camera-status]')).toHaveText('Using Fake Webcam A.');
  expect(await liveTrackDeviceIds(page)).toEqual(['fake-id-Fake Webcam A']);
  expect(await page.evaluate(() => (window as unknown as { __cameraRequests: unknown[] }).__cameraRequests)).toEqual([
    { facingMode: { ideal: 'environment' } },
    { facingMode: { exact: 'environment' } },
    { deviceId: { exact: 'fake-id-Fake Webcam B' } },
    { deviceId: { exact: 'fake-id-Fake Webcam A' } },
  ]);
});

test('single camera hides the flip button and closing releases the camera', async ({ page }) => {
  test.setTimeout(5000);
  await openCameraWithFakeDevices(page, [{ label: 'Fake Front', facing: 'user' }]);
  await expect(page.locator('[data-camera-flip]')).toBeHidden();

  await page.locator('.image-camera-close').click();

  await expect(page.locator('.image-camera-modal')).toHaveCount(0);
  expect(await liveTrackDeviceIds(page)).toEqual([]);
});
