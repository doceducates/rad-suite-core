import * as THREE from 'three';
import { ClippingManager } from './ClippingManager';

export interface SceneOptions {
  canvas: HTMLCanvasElement;
  antialias?: boolean;
}

export class AtlasScene {
  public scene: THREE.Scene;
  public camera: THREE.PerspectiveCamera;
  public renderer: THREE.WebGLRenderer;
  public clippingManager: ClippingManager;
  private animationFrameId: number | null = null;
  private isDisposed = false;

  constructor(options: SceneOptions) {
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0d1117); // Professional dark workstation background

    const aspect = options.canvas.clientWidth / (options.canvas.clientHeight || 1);
    this.camera = new THREE.PerspectiveCamera(45, aspect, 1, 5000);
    this.camera.position.set(0, 0, 1200); // Standard full-body anatomical view distance

    this.renderer = new THREE.WebGLRenderer({
      canvas: options.canvas,
      antialias: options.antialias ?? true,
      powerPreference: 'high-performance',
      alpha: true,
    });
    this.renderer.setSize(options.canvas.clientWidth, options.canvas.clientHeight, false);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.localClippingEnabled = true;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.clippingManager = new ClippingManager();
    this.setupLighting();
    this.startRenderLoop();
  }

  private setupLighting(): void {
    const ambientLight = new THREE.AmbientLight(0xffffff, 0.65);
    this.scene.add(ambientLight);

    // Key Light
    const keyLight = new THREE.DirectionalLight(0xffffff, 0.85);
    keyLight.position.set(400, 600, 800);
    keyLight.castShadow = true;
    this.scene.add(keyLight);

    // Fill Light (Cool tint)
    const fillLight = new THREE.DirectionalLight(0xa5c4e8, 0.45);
    fillLight.position.set(-400, 200, 600);
    this.scene.add(fillLight);

    // Rim Light (Highlight anatomical contours)
    const rimLight = new THREE.DirectionalLight(0xffeedd, 0.5);
    rimLight.position.set(0, -500, -600);
    this.scene.add(rimLight);
  }

  public handleResize(width: number, height: number): void {
    if (this.isDisposed || height === 0) return;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
  }

  private startRenderLoop = (): void => {
    if (this.isDisposed) return;
    this.renderer.render(this.scene, this.camera);
    this.animationFrameId = requestAnimationFrame(this.startRenderLoop);
  };

  public dispose(): void {
    this.isDisposed = true;
    if (this.animationFrameId !== null) {
      cancelAnimationFrame(this.animationFrameId);
    }
    this.clippingManager.dispose(this.scene);
    this.renderer.dispose();
    this.scene.clear();
  }
}
