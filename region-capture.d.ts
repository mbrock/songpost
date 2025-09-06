/**
 * Region Capture API Type Definitions
 * Based on W3C Editor's Draft 25 October 2024
 * https://w3c.github.io/mediacapture-region/
 */

/**
 * An opaque identifier that can be used to crop a video track
 * to a specific Element's coordinates
 */
declare class CropTarget {
  /**
   * Creates a CropTarget from an Element that can be used
   * as input to BrowserCaptureMediaStreamTrack.cropTo()
   *
   * @param element - The element to create a crop target from
   * @returns A promise that resolves to a CropTarget once the
   *          user agent has finished internal state propagation
   */
  static fromElement(element: Element): Promise<CropTarget>
}

/**
 * Extended MediaStreamTrack for browser display-surface capture
 * that supports cropping to specific page regions
 */
declare interface BrowserCaptureMediaStreamTrack extends MediaStreamTrack {
  /**
   * Instructs the user agent to start/stop cropping the video track
   * to the bounding client rectangle of the cropTarget's element
   *
   * @param cropTarget - The target to crop to, or null/undefined to stop cropping
   * @returns A promise that resolves when no more frames with the
   *          previous crop state will be delivered
   */
  cropTo(cropTarget?: CropTarget | null): Promise<undefined>

  /**
   * Creates a clone of this track. The cloned track starts uncropped
   * regardless of the crop state of the original track
   */
  clone(): BrowserCaptureMediaStreamTrack
}

/**
 * Augment the MediaStreamTrack interface to include cropTo when
 * it's a BrowserCaptureMediaStreamTrack
 */
declare interface MediaStreamTrack {
  /**
   * Available when the track is from getDisplayMedia() with a
   * browser display-surface. Check for existence before using.
   */
  cropTo?: (cropTarget?: CropTarget | null) => Promise<undefined>
}

/**
 * Augment Window to include CropTarget
 */
declare interface Window {
  CropTarget: typeof CropTarget
}
