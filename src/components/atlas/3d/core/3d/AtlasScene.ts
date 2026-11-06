import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { ClippingManager } from './ClippingManager';

export interface SceneOptions {
  canvas: HTMLCanvasElement;
  antialias?: boolean;
}

export class AtlasScene {
  public scene: THREE.Scene;
  public camera: THREE.PerspectiveCamera;
  public renderer: THREE.WebGLRenderer;
  public controls: OrbitControls;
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

    this.controls = new OrbitControls(this.camera, options.canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.05;
    this.controls.maxDistance = 3500;
    this.controls.minDistance = 150;
    this.controls.target.set(0, 0, 0);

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

  public fitCameraToObject(object: THREE.Object3D, offset = 1.4): void {
    const box = new THREE.Box3().setFromObject(object);
    if (box.isEmpty()) return;
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    const maxDim = Math.max(size.x, size.y, size.z);
    const fov = this.camera.fov * (Math.PI / 180);
    const cameraZ = Math.max(Math.abs((maxDim / 2) / Math.tan(fov / 2)) * offset, 300);
    this.camera.position.set(center.x, center.y + size.y * 0.1, center.z + cameraZ);
    this.camera.lookAt(center);
    this.controls.target.copy(center);
    this.controls.update();
  }

  private startRenderLoop = (): void => {
    if (this.isDisposed) return;
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
    this.animationFrameId = requestAnimationFrame(this.startRenderLoop);
  };

  public dispose(): void {
    this.isDisposed = true;
    if (this.animationFrameId !== null) {
      cancelAnimationFrame(this.animationFrameId);
    }
    this.controls.dispose();
    this.clippingManager.dispose(this.scene);
    this.renderer.dispose();
    this.scene.clear();
  }
}
