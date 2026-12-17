/**
 * 分叉传送带（合流/分流通用建模类）
 * 基于 options.params 的 input/output 出入口点线关系构建输送线模型。
 * 每段输送线包含：梯形/矩形顶面、左右挡板、支撑腿。
 */
import * as THREE from "three";

const surfaceMat = new THREE.MeshStandardMaterial({
	color: new THREE.Color("#4a4a4a"),
	metalness: 0.25,
	roughness: 0.75
});

const dangbanMat = new THREE.MeshStandardMaterial({
	color: new THREE.Color("#8d9bab"),
	metalness: 0.45,
	roughness: 0.5
});

const legMat = new THREE.MeshStandardMaterial({
	color: new THREE.Color("#5b6068"),
	metalness: 0.6,
	roughness: 0.4
});

const rollerMat = new THREE.MeshStandardMaterial({
	color: new THREE.Color("#cfd6dc"),
	metalness: 0.85,
	roughness: 0.35
});

export class Fork extends THREE.Object3D {
	public props: any;
	public lines: any[];
	public segments: any[];
	public centerOffset: { x: number; z: number };
	public mainDir: THREE.Vector3;
	public mainPerp: THREE.Vector3;

	constructor(options: any = {}) {
		super();
		this.name = "fork";
		this.props = {
			length: 2,
			width: 1,
			height: 1,
			bodyThickness: 0.08,
			dangbanHeight: 0.12,
			dangbanThickness: 0.03,
			legThickness: 0.06,
			legInset: 0.08,
			surfaceMaterialType: "flat",
			params: null
		};
		this.lines = [];
		this.segments = [];
		this.centerOffset = { x: 0, z: 0 };

		this.initData(options);
		this.create();
	}

	initData(options: any = {}) {
		const numberKeys = ["length", "width", "height", "bodyThickness", "dangbanHeight", "dangbanThickness", "legThickness", "legInset"];
		numberKeys.forEach(key => {
			if (options[key] !== undefined) {
				this.props[key] = Number(options[key]);
			}
		});
		if (options.surfaceMaterialType) {
			this.props.surfaceMaterialType = options.surfaceMaterialType;
		}
		this.props.params = options.params || this.getDefaultParams();
	}

	// 默认左右合流：主入口固定1米，左右入口中心线呈45度，其延长线交于中间入口终点
	getDefaultParams() {
		const width = this.props.width;
		const halfW = width / 2;
		const mainInLength = 1;
		const outLength = Math.max(this.props.length - mainInLength, 0.5);
		return {
			input: [
				{ type: "left", points: [{ x: 0, y: 0, z: -mainInLength }, { x: mainInLength - halfW, y: 0, z: -halfW }] },
				{ type: "center", points: [{ x: 0, y: 0, z: 0 }, { x: mainInLength, y: 0, z: 0 }] },
				{ type: "right", points: [{ x: 0, y: 0, z: mainInLength }, { x: mainInLength - halfW, y: 0, z: halfW }] }
			],
			output: [{ type: "center", points: [{ x: mainInLength, y: 0, z: 0 }, { x: mainInLength + outLength, y: 0, z: 0 }] }]
		};
	}

	create() {
		this.clearModel();
		this.setData();
		this.createBody();
		this.createDangban();
		this.createLeg();
		this.createHelper();
		this.applyCenterOffset();
	}

	// 计算并应用 xz 平面包围盒中心，使模型中心对齐到自身原点
	applyCenterOffset() {
		let minX = Infinity;
		let maxX = -Infinity;
		let minZ = Infinity;
		let maxZ = -Infinity;
		this.segments.forEach(segment => {
			segment.polygon.forEach((p: THREE.Vector3) => {
				minX = Math.min(minX, p.x);
				maxX = Math.max(maxX, p.x);
				minZ = Math.min(minZ, p.z);
				maxZ = Math.max(maxZ, p.z);
			});
		});
		if (minX === Infinity) {
			this.centerOffset = { x: 0, z: 0 };
		} else {
			this.centerOffset = { x: (minX + maxX) / 2, z: (minZ + maxZ) / 2 };
		}
		this.position.set(-this.centerOffset.x, 0, -this.centerOffset.z);
	}

	clearModel() {
		this.children.slice().forEach(child => {
			this.disposeObject(child, child.name === "ArrowHelper");
			this.remove(child);
		});
	}

	disposeObject(object, disposeMaterial = false) {
		object.traverse(obj => {
			if (obj.geometry) {
				obj.geometry.dispose();
			}
			if (disposeMaterial && obj.material) {
				const materials = Array.isArray(obj.material) ? obj.material : [obj.material];
				materials.forEach(material => material.dispose());
			}
		});
	}

	// xz 平面内逆时针旋转 90 度
	rotate90(v: THREE.Vector3) {
		return new THREE.Vector3(-v.z, 0, v.x);
	}

	// 计算 xz 平面内两条直线的交点
	lineIntersect(p1: THREE.Vector3, d1: THREE.Vector3, p2: THREE.Vector3, d2: THREE.Vector3) {
		const cross = (a: THREE.Vector3, b: THREE.Vector3) => a.x * b.z - a.z * b.x;
		const denom = cross(d1, d2);
		if (Math.abs(denom) < 1e-9) {
			return null;
		}
		const diff = new THREE.Vector3(p2.x - p1.x, 0, p2.z - p1.z);
		const t = cross(diff, d2) / denom;
		return { x: p1.x + t * d1.x, z: p1.z + t * d1.z };
	}

	setData() {
		const params = this.props.params || this.getDefaultParams();
		const width = this.props.width;
		const halfW = width / 2;
		const height = this.props.height;

		// 收集所有原始分段（input + output）
		const rawSegments: any[] = [];
		["input", "output"].forEach(role => {
			const list = params[role] || [];
			list.forEach((item, index) => {
				const s = item.points && item.points[0];
				const e = item.points && item.points[1];
				if (!s || !e) {
					return;
				}
				rawSegments.push({
					role,
					type: item.type,
					index,
					start: new THREE.Vector3(s.x, s.y || 0, s.z),
					end: new THREE.Vector3(e.x, e.y || 0, e.z)
				});
			});
		});

		// 主干方向：取 center 直段的中心线方向
		const centerSeg = rawSegments.find(item => item.type === "center");
		let mainDir = new THREE.Vector3(1, 0, 0);
		if (centerSeg) {
			mainDir = centerSeg.end.clone().sub(centerSeg.start);
			mainDir.y = 0;
			if (mainDir.length() > 1e-9) {
				mainDir.normalize();
			} else {
				mainDir.set(1, 0, 0);
			}
		}
		const mainPerp = this.rotate90(mainDir);

		this.segments = [];
		rawSegments.forEach(item => {
			const dir = item.end.clone().sub(item.start);
			dir.y = 0;
			const length = dir.length();
			if (length <= 1e-9) {
				return;
			}
			dir.normalize();
			const perp = this.rotate90(dir);

			// 剪切方向：center 两端垂直剪切（矩形）；left/right 按主干方向剪切（梯形）
			let startClipDir: THREE.Vector3;
			let endClipDir: THREE.Vector3;
			if (item.type === "center") {
				startClipDir = perp;
				endClipDir = perp;
			} else if (item.role === "input") {
				// 合流：起点对齐主干起点线，终点对齐主干边线
				startClipDir = mainPerp;
				endClipDir = mainDir;
			} else {
				// 分流：起点对齐主干边线，终点对齐主干终点线
				startClipDir = mainDir;
				endClipDir = mainPerp;
			}

			// 端面沿各自剪切方向向外扩展半个宽度，使斜向分支的起点宽度与终点宽度等于 options.width。
			// 起点偏移方向的符号需根据分支方向与剪切方向的关系确定，保证两侧边线与中心线平行。
			const crossXZ = (a: THREE.Vector3, b: THREE.Vector3) => a.x * b.z - a.z * b.x;
			const denom = crossXZ(dir, startClipDir);
			let startSign = 1;
			if (Math.abs(denom) > 1e-9) {
				startSign = Math.sign(crossXZ(dir, endClipDir) / denom);
			}
			const startA = item.start.clone().add(startClipDir.clone().multiplyScalar(startSign * halfW));
			const startB = item.start.clone().add(startClipDir.clone().multiplyScalar(-startSign * halfW));
			const endA = item.end.clone().add(endClipDir.clone().multiplyScalar(halfW));
			const endB = item.end.clone().add(endClipDir.clone().multiplyScalar(-halfW));

			const start = item.start.clone();
			start.y = height;
			const end = item.end.clone();
			end.y = height;
			const center = start.clone().add(end).multiplyScalar(0.5);

			this.segments.push({
				role: item.role,
				type: item.type,
				index: item.index,
				start,
				end,
				center,
				dir,
				perp,
				length,
				angle: Math.atan2(dir.z, dir.x),
				// 顶面四个角（顺序：startA, startB, endB, endA）
				polygon: [
					new THREE.Vector3(startA.x, height, startA.z),
					new THREE.Vector3(startB.x, height, startB.z),
					new THREE.Vector3(endB.x, height, endB.z),
					new THREE.Vector3(endA.x, height, endA.z)
				]
			});
		});
	}

	createBody() {
		const body = new THREE.Group();
		body.name = "body";
		this.add(body);
		this.segments.forEach((segment, index) => {
			this.createSurface(body, segment, index);
		});
	}

	createSurface(group, segment, index) {
		if (this.props.surfaceMaterialType === "cylinder") {
			this.createCylinderSurface(group, segment, index);
			return;
		}
		this.createFlatSurface(group, segment, index);
	}
	// 创建平面表面
	createFlatSurface(group, segment, index) {
		const pts = segment.polygon;
		const shape = new THREE.Shape();
		shape.moveTo(pts[0].x, pts[0].z);
		for (let i = 1; i < pts.length; i++) {
			shape.lineTo(pts[i].x, pts[i].z);
		}
		shape.closePath();

		const geometry = new THREE.ExtrudeGeometry(shape, {
			depth: this.props.bodyThickness,
			bevelEnabled: false
		});
		const mesh = new THREE.Mesh(geometry, surfaceMat);
		mesh.name = `surface_${segment.role}_${segment.type}`;
		// Shape 位于 XY 平面（Y 映射世界 Z），沿 +Z 挤出后绕 X 轴旋转 90 度，使挤出方向朝下
		mesh.rotation.x = Math.PI / 2;
		mesh.position.y = this.props.height;
		group.add(mesh);
	}

	// 计算过 linePoint、方向为 lineDir 的直线与凸多边形 polygon 的交点（返回弦的两个端点，位于 xz 平面）
	getChord(linePoint: THREE.Vector3, lineDir: THREE.Vector3, polygon: THREE.Vector3[]) {
		const crossXZ = (a: THREE.Vector3, b: THREE.Vector3) => a.x * b.z - a.z * b.x;
		const points: THREE.Vector3[] = [];
		for (let i = 0; i < polygon.length; i++) {
			const v0 = polygon[i];
			const v1 = polygon[(i + 1) % polygon.length];
			const e = new THREE.Vector3(v1.x - v0.x, 0, v1.z - v0.z);
			const denom = crossXZ(lineDir, e);
			if (Math.abs(denom) < 1e-9) {
				continue;
			}
			const d = new THREE.Vector3(v0.x - linePoint.x, 0, v0.z - linePoint.z);
			const t = crossXZ(d, e) / denom;
			const u = crossXZ(d, lineDir) / denom;
			if (u >= -1e-6 && u <= 1 + 1e-6) {
				points.push(new THREE.Vector3(linePoint.x + t * lineDir.x, linePoint.y, linePoint.z + t * lineDir.z));
			}
		}
		const unique: THREE.Vector3[] = [];
		points.forEach(p => {
			if (!unique.some(q => q.distanceTo(p) < 1e-6)) {
				unique.push(p);
			}
		});
		return unique.length === 2 ? unique : null;
	}

	// 滚筒结构表面（surfaceMaterialType = cylinder）：沿输送方向排列滚筒，滚筒轴线垂直于输送方向。
	// 每个滚筒的长度根据其扫掠线与多边形相交得到的弦长动态计算，完整填充梯形/矩形区域，
	// 包括靠近起点端面（与主干起点平行）和终点端面（与主干边线相接）的三角区域。
	createCylinderSurface(group, segment, index) {
		const { bodyThickness, height } = this.props;
		const rollerRadius = bodyThickness / 2;
		const rollerDiameter = bodyThickness;
		// 滚筒之间留半个直径的间隙
		const gap = rollerDiameter * 0.5;
		const pitch = rollerDiameter + gap;

		const polygon = segment.polygon;
		const dir = segment.dir;
		const perp = segment.perp;

		// 计算多边形沿输送方向的完整扫掠范围，确保滚筒覆盖到起点端面与终点端面附近
		const start = segment.start;
		let sMin = Infinity;
		let sMax = -Infinity;
		polygon.forEach(v => {
			const s = (v.x - start.x) * dir.x + (v.z - start.z) * dir.z;
			sMin = Math.min(sMin, s);
			sMax = Math.max(sMax, s);
		});
		const range = sMax - sMin;
		let count = Math.round(range / pitch);
		if (count < 1) {
			count = 1;
		}
		const spacing = range / count;

		// 使用单位长度圆柱（高 1，沿 Y 轴），按每个滚筒的实际弦长缩放 Y 轴
		const geometry = new THREE.CylinderGeometry(rollerRadius, rollerRadius, 1, 24);
		const quaternion = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), perp);

		const instancedMesh = new THREE.InstancedMesh(geometry, rollerMat, count);
		instancedMesh.name = `surface_${segment.role}_${segment.type}`;

		const matrix = new THREE.Matrix4();
		const scale = new THREE.Vector3(1, 1, 1);
		let placed = 0;
		for (let i = 0; i < count; i++) {
			const s = sMin + (i + 0.5) * spacing;
			const sweepPoint = new THREE.Vector3(start.x + dir.x * s, 0, start.z + dir.z * s);
			const chord = this.getChord(sweepPoint, perp, polygon);
			if (!chord) {
				continue;
			}
			const length = chord[0].distanceTo(chord[1]);
			if (length <= 1e-6) {
				continue;
			}
			const mid = chord[0].clone().add(chord[1]).multiplyScalar(0.5);
			mid.y = height - rollerRadius;
			scale.set(1, length, 1);
			matrix.compose(mid, quaternion, scale);
			instancedMesh.setMatrixAt(placed, matrix);
			placed++;
		}
		instancedMesh.count = placed;
		instancedMesh.instanceMatrix.needsUpdate = true;
		group.add(instancedMesh);
	}

	createDangban() {
		const group = new THREE.Group();
		group.name = "dangban";
		this.add(group);
		const { dangbanHeight, dangbanThickness, height, bodyThickness } = this.props;
		const baffleY = height - bodyThickness + dangbanHeight / 2;

		// 斜向段与主干相接的端面（沿主干方向），用于裁剪主干侧挡板，避免遮挡斜向物料
		const connectionFaces: any[] = [];
		this.segments.forEach(segment => {
			if (segment.type === "center") {
				return;
			}
			const face = segment.role === "input"
				? [segment.polygon[2], segment.polygon[3]] // 合流：末端端面 endB -> endA
				: [segment.polygon[0], segment.polygon[1]]; // 分流：起始端面 startA -> startB
			connectionFaces.push(face);
		});

		this.segments.forEach(segment => {
			// 顶面两条侧边（平行于中心线）：startA->endA、startB->endB
			const sides = [
				[segment.polygon[0], segment.polygon[3]],
				[segment.polygon[1], segment.polygon[2]]
			];
			sides.forEach(side => {
				const p1 = side[0];
				const p2 = side[1];
				const edgeDir = new THREE.Vector3(p2.x - p1.x, 0, p2.z - p1.z);
				const edgeLen = edgeDir.length();
				if (edgeLen <= 1e-9) {
					return;
				}
				edgeDir.normalize();

				// 主干段裁掉与斜向段相接的区间，形成不连续的侧挡板
				let subRanges: Array<{ t0: number; t1: number }> = [{ t0: 0, t1: 1 }];
				if (segment.type === "center") {
					const trims: Array<[number, number]> = [];
					connectionFaces.forEach(face => {
						const trim = this.getTrimInterval(side, edgeDir, edgeLen, face);
						if (trim) {
							trims.push(trim);
						}
					});
					subRanges = this.getSubRanges(trims);
				}

				subRanges.forEach(range => {
					const { t0, t1 } = range;
					if (t1 - t0 <= 1e-6) {
						return;
					}
					const subLen = edgeLen * (t1 - t0);
					const mid = new THREE.Vector3(
						p1.x + edgeDir.x * edgeLen * (t0 + t1) / 2,
						baffleY,
						p1.z + edgeDir.z * edgeLen * (t0 + t1) / 2
					);
					// 外法向：从分段中心指向侧边中点
					const outward = new THREE.Vector3(mid.x - segment.center.x, 0, mid.z - segment.center.z);
					if (outward.length() < 1e-9) {
						outward.copy(segment.perp);
					}
					outward.normalize();

					const geometry = new THREE.BoxGeometry(subLen, dangbanHeight, dangbanThickness);
					const mesh = new THREE.Mesh(geometry, dangbanMat);
					mesh.name = `dangban_${segment.role}_${segment.type}`;
					mesh.position.set(
						mid.x + outward.x * (dangbanThickness / 2),
						mid.y,
						mid.z + outward.z * (dangbanThickness / 2)
					);
					mesh.rotation.y = Math.atan2(-edgeDir.z, edgeDir.x);
					group.add(mesh);
				});
			});

			// 滚筒模式：斜向段起点端面加铁片挡板，高度与滚筒同高
			this.createRollerStartPlate(group, segment);
		});
	}

	// 滚筒模式下在斜向段起点端面添加铁片挡板（模仿滚筒床端部的封边铁片）
	createRollerStartPlate(group: THREE.Group, segment: any) {
		if (this.props.surfaceMaterialType !== "cylinder" || segment.type === "center") {
			return;
		}
		const { bodyThickness, dangbanThickness, height } = this.props;
		// 起点端面：startA -> startB
		const startA = segment.polygon[0];
		const startB = segment.polygon[1];
		const edgeDir = new THREE.Vector3(startB.x - startA.x, 0, startB.z - startA.z);
		const edgeLen = edgeDir.length();
		if (edgeLen <= 1e-9) {
			return;
		}
		edgeDir.normalize();

		const midX = (startA.x + startB.x) / 2;
		const midZ = (startA.z + startB.z) / 2;

		// 起点端面外法线（xz 平面），取指向起点外侧的方向，用于将挡板沿法线外移，避免与滚筒穿模
		const outward = this.rotate90(edgeDir);
		const toCenter = new THREE.Vector3(segment.center.x - midX, 0, segment.center.z - midZ);
		if (outward.x * toCenter.x + outward.z * toCenter.z > 0) {
			outward.multiplyScalar(-1);
		}
		// 挡板沿端面外法线向起点外侧偏移 2 厘米
		const outwardOffset = 0.02;

		// 挡板高度与滚筒同高（滚筒直径 = bodyThickness），垂直方向与滚筒对齐
		const plateHeight = bodyThickness;
		const geometry = new THREE.BoxGeometry(edgeLen, plateHeight, dangbanThickness);
		const mesh = new THREE.Mesh(geometry, dangbanMat);
		mesh.name = `rollerStartPlate_${segment.role}_${segment.type}`;
		mesh.position.set(
			midX + outward.x * outwardOffset,
			height - plateHeight / 2,
			midZ + outward.z * outwardOffset
		);
		mesh.rotation.y = Math.atan2(-edgeDir.z, edgeDir.x);
		group.add(mesh);
	}

	// 计算斜向段端面与侧边所在直线的裁剪区间（相对侧边长度的 t 参数，裁剪后区间已限定在 [0,1]）
	getTrimInterval(side: any[], edgeDirN: THREE.Vector3, edgeLen: number, face: any[]): [number, number] | null {
		const p1 = side[0];
		const midX = (face[0].x + face[1].x) / 2;
		const midZ = (face[0].z + face[1].z) / 2;
		// 端面中点到侧边所在直线的垂直距离（xz 平面叉积）
		const cross = (midX - p1.x) * edgeDirN.z - (midZ - p1.z) * edgeDirN.x;
		if (Math.abs(cross) > 1e-4) {
			return null;
		}
		const t0 = ((face[0].x - p1.x) * edgeDirN.x + (face[0].z - p1.z) * edgeDirN.z) / edgeLen;
		const t1 = ((face[1].x - p1.x) * edgeDirN.x + (face[1].z - p1.z) * edgeDirN.z) / edgeLen;
		const a = Math.max(0, Math.min(t0, t1));
		const b = Math.min(1, Math.max(t0, t1));
		if (b - a <= 1e-6) {
			return null;
		}
		return [a, b];
	}

	// 根据裁剪区间求补集，得到保留区间（未裁剪时返回 [0,1]，全部裁剪时返回空数组）
	getSubRanges(trims: Array<[number, number]>): Array<{ t0: number; t1: number }> {
		if (!trims.length) {
			return [{ t0: 0, t1: 1 }];
		}
		trims.sort((a, b) => a[0] - b[0]);
		const merged: Array<[number, number]> = [];
		trims.forEach(t => {
			if (!merged.length || t[0] > merged[merged.length - 1][1] + 1e-6) {
				merged.push([t[0], t[1]]);
			} else {
				merged[merged.length - 1][1] = Math.max(merged[merged.length - 1][1], t[1]);
			}
		});
		const result: Array<{ t0: number; t1: number }> = [];
		let cursor = 0;
		merged.forEach(([a, b]) => {
			if (a > cursor + 1e-6) {
				result.push({ t0: cursor, t1: a });
			}
			cursor = Math.max(cursor, b);
		});
		if (cursor < 1 - 1e-6) {
			result.push({ t0: cursor, t1: 1 });
		}
		return result;
	}

	createLeg() {
		const group = new THREE.Group();
		group.name = "Leg";
		this.add(group);
		const { legThickness, legInset, height, bodyThickness } = this.props;
		const legHeight = Math.max(height - bodyThickness, 0.001);
		const geometry = new THREE.BoxGeometry(legThickness, legHeight, legThickness);

		this.segments.forEach(segment => {
			const corners: THREE.Vector3[] = [];
			// 入口段在起点布腿；出口段或 center 段在终点布腿
			if (segment.role === "input") {
				corners.push(segment.polygon[0], segment.polygon[1]);
			}
			if (segment.role === "output" || segment.type === "center") {
				corners.push(segment.polygon[3], segment.polygon[2]);
			}

			corners.forEach(corner => {
				const inward = new THREE.Vector3(segment.center.x - corner.x, 0, segment.center.z - corner.z);
				const dist = inward.length();
				let lx = corner.x;
				let lz = corner.z;
				if (dist > 1e-9) {
					inward.normalize();
					lx = corner.x + inward.x * legInset;
					lz = corner.z + inward.z * legInset;
				}
				const mesh = new THREE.Mesh(geometry, legMat);
				mesh.name = `leg_${segment.role}_${segment.type}`;
				mesh.position.set(lx, legHeight / 2, lz);
				group.add(mesh);
			});
		});
	}

	createHelper() {
		const helper = new THREE.Group();
		helper.name = "ArrowHelper";
		this.add(helper);
		this.segments.forEach(segment => {
			const dir = segment.end.clone().sub(segment.start);
			const length = dir.length();
			if (length <= 0) {
				return;
			}
			dir.normalize();
			const arrow = new THREE.ArrowHelper(dir, segment.start.clone(), length, this.getHelperColor(segment), Math.min(0.15, length / 2), Math.min(0.08, length / 4));
			arrow.position.y = (this.props.height - this.props.bodyThickness) + this.props.dangbanHeight + 0.02;
			helper.add(arrow);
		});
	}

	getHelperColor(segment) {
		if (segment.role === "output") {
			return 0xff3b3b;
		}
		if (segment.type === "center") {
			return 0x66ff66;
		}
		return 0xffcc00;
	}

	removeHelper() {
		this.children.slice().forEach(item => {
			if (item.name === "ArrowHelper") {
				this.disposeObject(item, true);
				this.remove(item);
			}
		});
	}

	showModelHelper() {
		this.children.forEach(item => {
			if (item.name === "ArrowHelper") {
				item.visible = true;
			}
		});
	}

	hideModelHelper() {
		this.children.forEach(item => {
			if (item.name === "ArrowHelper") {
				item.visible = false;
			}
		});
	}

	update(options: any = {}) {
		this.initData(options);
		this.create();
	}

	getGeoData(options: any = {}) {
		const { toWorldSpace = false } = options;
		// 主分支（center）的衔接点：入口终点 = 出口起点 = 左右分支汇聚端
		const inputCenter = this.segments.find(segment => segment.role === "input" && segment.type === "center");
		const outputCenter = this.segments.find(segment => segment.role === "output" && segment.type === "center");
		const junction = inputCenter ? inputCenter.end.clone() : (outputCenter ? outputCenter.start.clone() : null);
		const segments = this.segments.map(segment => {
			const start = segment.start.clone();
			const end = segment.end.clone();
			// 主分支（center）按实际起点终点；左右斜向分支的汇聚端取延长线端点（主分支衔接点）
			if (junction && segment.type !== "center") {
				if (segment.role === "input") {
					// 合流：左右分支终点取延长线端点（主分支入口终点）
					end.copy(junction);
				} else {
					// 分流：左右分支起点取反向延长线端点（主分支出口起点）
					start.copy(junction);
				}
			}
			if (toWorldSpace) {
				start.applyMatrix4(this.matrixWorld);
				end.applyMatrix4(this.matrixWorld);
			} else {
				// 与 line.js 保持一致：局部坐标应相对于模型自身原点。
				// applyCenterOffset() 已按包围盒中心把模型偏移居中（position = -centerOffset），
				// 这里须减去该偏移，否则后端拿到的仍是未居中的原始坐标，
				// 导致物料从输送线"中间"（汇聚点）而非支线入口端开始移动。
				start.x -= this.centerOffset.x;
				start.z -= this.centerOffset.z;
				end.x -= this.centerOffset.x;
				end.z -= this.centerOffset.z;
			}
			return {
				role: segment.role,
				type: segment.type,
				points: [
					{ x: start.x, y: start.y, z: start.z },
					{ x: end.x, y: end.y, z: end.z }
				],
				length: start.distanceTo(end)
			};
		});
		return {
			type: "ForkConveyor",
			params: this.props.params,
			segments
		};
	}

	calculateLineLength(line) {}

	getModelSize() {
		const box = new THREE.Box3();
		this.children.forEach(child => {
			if (child.name !== "ArrowHelper") {
				box.expandByObject(child);
			}
		});
		const size = box.getSize(new THREE.Vector3());
		return {
			width: size.z,
			height: size.y,
			length: size.x
		};
	}
}