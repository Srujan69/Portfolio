let world;
let drog;

function setup() {
  noCanvas();

  world = new AFrameP5.World('VRScene');
  world.setBackground(6, 18, 31);       // deep-sea blue
  world.removeDefaultWorldLighting();   // use our own lights instead

  // The creature
  drog = new AFrameP5.GLTF({
    asset: 'drog',
    x: 0, y: 1.6, z: 1,
    scaleX: 0.1, scaleY: 0.1, scaleZ: 0.1
  });
  world.add(drog);

  // Lights (same look as the version that worked)
  world.add(new AFrameP5.Light({ type: 'ambient', color: '#6f8fb0', intensity: 0.4 }));
  world.add(new AFrameP5.Light({ type: 'directional', color: '#ffffff', intensity: 0.9, x: 2, y: 4, z: 2 }));
  world.add(new AFrameP5.Light({ type: 'directional', color: '#4fc3ff', intensity: 0.8, x: -3, y: 1, z: -6 }));
}

function draw() {
  drog.spinY(0.2);   // slow turntable
}
