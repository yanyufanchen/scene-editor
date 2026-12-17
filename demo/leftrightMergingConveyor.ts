




import * as THREE from "three";
import { BaseSimulator } from "../utils/BaseSimulator";
// import { SensorModel } from "../utils/modelApi/SensorModel";
import { Fork } from "../utils/modelApi/ConveyorModel";
// 左右合流输送线
export class LeftRightMergingConveyor extends BaseSimulator {
    // private inGroup: THREE.Group;
    // private outGroup: THREE.Group;
    // private pickGroup: THREE.Group;

    constructor(model3d) {
        console.log(model3d, "model3d")
        super(model3d);
        // this.enum={
        //     inDirection:['left','right','top','bottom'],
        // }
        this.options = {
            length: 3,
            width: 1,
            height: 1,
            // 输送线表面材质类型  皮面flat或滚筒cylinder
            surfaceMaterialType:'flat', 
            params: null,
        };

        this.initOptions();
    }

    buildParams() {
        const length = Number(this.options.length) || 2;
        const width = Number(this.options.width) || 1;
        // 主入口长度固定1米
        // const mainInLength = 1.5;
        const mainInLength = length/2;
        const halfW = width / 2;
        // const outLength = Math.max(length - mainInLength, 0.5);
        const outLength = length/2
        // 斜向入口中线与主干中线成45度，其延长线交于中间入口终点 (mainInLength, 0)
        this.options.params = {
            input: [
                {
                    type: 'left',
                    points: [{ x: 0, y: 0, z: -mainInLength }, { x: mainInLength - halfW, y: 0, z: -halfW }]
                },
                {
                    type: 'center',
                    points: [{ x: 0, y: 0, z: 0 }, { x: mainInLength, y: 0, z: 0 }]
                },
                {
                    type: 'right',
                    points: [{ x: 0, y: 0, z: mainInLength }, { x: mainInLength - halfW, y: 0, z: halfW }]
                }
            ],
            output: [
                {
                    type: 'center',
                    points: [{ x: mainInLength, y: 0, z: 0 }, { x: mainInLength + outLength, y: 0, z: 0 }]
                }
            ]
        };
        return this.options.params;
    }

    async create(data) {
        console.log(this, data, "this.options")


        this.buildParams();

        let model = new Fork(this.options);
        this.model = model;
        this.add(model);
        this.model3d.child3D = model;
        this.setSimulatorCreate();
        return this;

    }
    update(options = {}): void {
        Object.assign(this.options, options);
        this.buildParams();
        if (this.model) {
            this.model.update(this.options);
        }
    }

    getModelSize(): any {
        return this.model.getModelSize();
    }
   

    public setSimulatorCreate() { }
}