import { Entity, Vector2 } from './types';

export interface QuadTreeBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface QuadTreeNode<T extends Entity> {
  topLeft: QuadTree<T>;
  topRight: QuadTree<T>;
  bottomLeft: QuadTree<T>;
  bottomRight: QuadTree<T>;
}

export class QuadTree<T extends Entity> {
  private maxObjects: number;
  private maxLevels: number;
  private level: number;
  private bounds: QuadTreeBounds;
  private objects: T[];
  private nodes: QuadTreeNode<T> | null = null;

  constructor(
    bounds: QuadTreeBounds,
    level: number = 0,
    maxObjects: number = 10,
    maxLevels: number = 5
  ) {
    this.maxObjects = maxObjects;
    this.maxLevels = maxLevels;
    this.level = level;
    this.bounds = bounds;
    this.objects = [];
  }

  clear(): void {
    this.objects = [];
    if (this.nodes !== null) {
      this.nodes.topLeft.clear();
      this.nodes.topRight.clear();
      this.nodes.bottomLeft.clear();
      this.nodes.bottomRight.clear();
      this.nodes = null;
    }
  }

  private split(): void {
    const nextLevel = this.level + 1;
    const subWidth = this.bounds.width / 2;
    const subHeight = this.bounds.height / 2;
    const x = this.bounds.x;
    const y = this.bounds.y;

    this.nodes = {
      topLeft: new QuadTree<T>(
        { x, y, width: subWidth, height: subHeight },
        nextLevel,
        this.maxObjects,
        this.maxLevels
      ),
      topRight: new QuadTree<T>(
        { x: x + subWidth, y, width: subWidth, height: subHeight },
        nextLevel,
        this.maxObjects,
        this.maxLevels
      ),
      bottomLeft: new QuadTree<T>(
        { x, y: y + subHeight, width: subWidth, height: subHeight },
        nextLevel,
        this.maxObjects,
        this.maxLevels
      ),
      bottomRight: new QuadTree<T>(
        { x: x + subWidth, y: y + subHeight, width: subWidth, height: subHeight },
        nextLevel,
        this.maxObjects,
        this.maxLevels
      ),
    };

    for (let i = this.objects.length - 1; i >= 0; i--) {
      const obj = this.objects[i];
      const quadrants = this.getQuadrant(obj);
      if (quadrants.length > 0) {
        for (const q of quadrants) {
          this.nodes[q].insert(obj);
        }
      }
    }
    this.objects = [];
  }

  private getQuadrant(entity: T): Array<keyof QuadTreeNode<T>> {
    const quadrants: Array<keyof QuadTreeNode<T>> = [];
    const x = entity.position.x - entity.radius;
    const y = entity.position.y - entity.radius;
    const r = entity.radius * 2;

    const verticalMidpoint = this.bounds.x + this.bounds.width / 2;
    const horizontalMidpoint = this.bounds.y + this.bounds.height / 2;

    const startIsNorth = y < horizontalMidpoint;
    const startIsWest = x < verticalMidpoint;
    const endIsEast = x + r > verticalMidpoint;
    const endIsSouth = y + r > horizontalMidpoint;

    if (startIsNorth) {
      if (startIsWest) quadrants.push('topLeft');
      if (endIsEast) quadrants.push('topRight');
    }
    if (endIsSouth) {
      if (startIsWest) quadrants.push('bottomLeft');
      if (endIsEast) quadrants.push('bottomRight');
    }

    return quadrants;
  }

  insert(entity: T): void {
    if (this.nodes !== null) {
      const quadrants = this.getQuadrant(entity);
      if (quadrants.length > 0) {
        for (const q of quadrants) {
          this.nodes[q].insert(entity);
        }
        return;
      }
    }

    this.objects.push(entity);

    if (this.objects.length > this.maxObjects && this.level < this.maxLevels) {
      if (this.nodes === null) {
        this.split();
      }
    }
  }

  retrieve(entity: T): T[] {
    const found: Set<T> = new Set();
    const quadrants = this.getQuadrant(entity);

    for (const obj of this.objects) {
      found.add(obj);
    }

    if (this.nodes !== null) {
      for (const q of quadrants) {
        const childResults = this.nodes[q].retrieve(entity);
        for (const obj of childResults) {
          found.add(obj);
        }
      }
    }

    return Array.from(found);
  }

  retrieveInRadius(position: Vector2, radius: number): T[] {
    const searchEntity = {
      id: '__search__',
      position,
      radius,
    } as T;

    const candidates = this.retrieve(searchEntity);
    const results: T[] = [];

    for (const obj of candidates) {
      const dx = obj.position.x - position.x;
      const dy = obj.position.y - position.y;
      const distSq = dx * dx + dy * dy;
      const threshold = radius + obj.radius;
      if (distSq <= threshold * threshold) {
        results.push(obj);
      }
    }

    return results;
  }

  insertAll(entities: T[]): void {
    for (const entity of entities) {
      this.insert(entity);
    }
  }

  getAllObjects(): T[] {
    let all: T[] = [...this.objects];
    if (this.nodes !== null) {
      all = all.concat(
        this.nodes.topLeft.getAllObjects(),
        this.nodes.topRight.getAllObjects(),
        this.nodes.bottomLeft.getAllObjects(),
        this.nodes.bottomRight.getAllObjects()
      );
    }
    return all;
  }
}
