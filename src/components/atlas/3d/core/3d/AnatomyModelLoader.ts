import * as THREE from 'three';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import type { AnatomyNodeManager } from './AnatomyNodeManager';
import type { ClippingManager } from './ClippingManager';
import { ANATOMICAL_SYSTEMS } from '../../data/systems';
import type { AnatomicalStructure, AnatomicalSystemId } from '../../data/schema';

export interface ModelManifestItem {
  id: string;
  name: string;
  category: string;
  system: AnatomicalSystemId;
  file: string;
  sizeBytes: number;
}

export class AnatomyModelLoader {
  private objLoader = new OBJLoader();
  private manifest: ModelManifestItem[] = [];

  public async fetchManifest(): Promise<ModelManifestItem[]> {
    if (this.manifest.length > 0) return this.manifest;
    try {
      const res = await fetch('/models/manifest.json');
      if (res.ok) {
        this.manifest = await res.json();
      }
    } catch (err) {
      console.error('[AnatomyModelLoader] Failed to fetch manifest:', err);
    }
    return this.manifest;
  }

  public async loadCategoryModels(
    category: string,
    nodeManager: AnatomyNodeManager,
    clippingManager: ClippingManager,
    onProgress?: (loaded: number, total: number) => void
  ): Promise<number> {
    const items = await this.fetchManifest();
    const filtered = category === 'all' 
      ? items.slice(0, 80) // Initial batch for performance
      : items.filter((i) => i.category === category);

    let loadedCount = 0;
    const total = filtered.length;

    for (const item of filtered) {
      try {
        const obj = await this.loadObjPromise(item.file);
        const sysMeta = ANATOMICAL_SYSTEMS[item.system] || ANATOMICAL_SYSTEMS.skeletal;

        obj.traverse((child) => {
          if ((child as THREE.Mesh).isMesh) {
            const mesh = child as THREE.Mesh;
            mesh.geometry.computeVertexNormals();

            // Auto-scale meshes to millimeter world dimensions
            mesh.geometry.computeBoundingBox();
            const bbox = mesh.geometry.boundingBox;
            if (bbox) {
              const maxDim = Math.max(
                bbox.max.x - bbox.min.x,
                bbox.max.y - bbox.min.y,
                bbox.max.z - bbox.min.z
              );
              // Normalize if scale is too tiny or massive
              if (maxDim > 0 && maxDim < 5) {
                mesh.geometry.scale(100, 100, 100);
              } else if (maxDim > 3000) {
                mesh.geometry.scale(0.1, 0.1, 0.1);
              }
            }

            const material = new THREE.MeshStandardMaterial({
              color: new THREE.Color(sysMeta.colorHex),
              roughness: 0.35,
              metalness: 0.1,
              side: THREE.DoubleSide,
            });

            const struct: AnatomicalStructure = {
              id: item.id,
              slug: item.id,
              name: item.name,
              latinName: `Terminologia: ${item.name}`,
              system: item.system,
              region: 'thorax',
              description: `${item.name} 3D anatomical structure extracted from Human Body Atlas.`,
              modelMeshId: item.id,
            };

            nodeManager.registerStructureMesh(struct, mesh.geometry, material, clippingManager);
          }
        });

        loadedCount++;
        onProgress?.(loadedCount, total);
      } catch (err) {
        console.warn(`[AnatomyModelLoader] Skipping ${item.id}:`, err);
      }
    }

    return loadedCount;
  }

  private loadObjPromise(url: string): Promise<THREE.Group> {
    return new Promise((resolve, reject) => {
      this.objLoader.load(url, resolve, undefined, reject);
    });
  }
}
