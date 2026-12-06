/* Driver-eye anchors and an articulated steering wheel for the player cars. */
(function (B, T) {
  'use strict';

  const PI = Math.PI;
  const color = (hex) => new T.Color(hex).convertSRGBToLinear();
  const material = (hex, roughness, metalness = 0) => new T.MeshStandardMaterial({ color: color(hex), roughness, metalness });
  const rubber = material(0x282b30, 0.82);
  const trim = material(0x34383d, 0.55);
  const metal = material(0x7b8390, 0.43, 0.42);
  const stripe = new T.MeshBasicMaterial({ color: color(0xedb44f) });
  const dial = new T.MeshBasicMaterial({ color: color(0x121418) });
  const mark = new T.MeshBasicMaterial({ color: color(0xe2dfce) });
  const red = new T.MeshBasicMaterial({ color: color(0xe25c4d) });
  const rimGeo = new T.TorusGeometry(0.176, 0.018, 10, 48);
  const stripeGeo = new T.TorusGeometry(0.176, 0.019, 9, 12, 0.18).rotateZ(PI / 2 - 0.09).translate(0, 0, 0.004);
  const spokeGeo = new T.BoxGeometry(0.122, 0.036, 0.018).translate(0.105, 0, -0.004);
  const inlayGeo = new T.BoxGeometry(0.084, 0.01, 0.004).translate(0.102, 0, 0.006);
  const hubGeo = new T.CylinderGeometry(0.065, 0.075, 0.047, 24).rotateX(PI / 2).translate(0, 0, 0.011);
  const columnGeo = new T.CylinderGeometry(0.028, 0.036, 0.23, 12).rotateX(PI / 2).translate(0, 0, -0.116);
  const dashPodGeo = new T.BoxGeometry(0.32, 0.12, 0.052);
  const bezelGeo = new T.TorusGeometry(0.049, 0.003, 6, 24);
  const faceGeo = new T.CircleGeometry(0.049, 28);
  const tickGeo = new T.BoxGeometry(0.0022, 0.004, 0.001);
  const needleGeo = new T.BoxGeometry(0.0022, 0.036, 0.002).translate(0, 0.016, 0);

  function mesh(parent, geometry, mat, x = 0, y = 0, z = 0) {
    const part = new T.Mesh(geometry, mat);
    part.position.set(x, y, z);
    parent.add(part);
    return part;
  }

  function faceDriver(group, tilt) {
    group.rotation.y = -PI / 2;
    group.rotateX(-tilt);
  }

  function makeInstruments(parent, mount) {
    const pod = new T.Group();
    pod.position.copy(mount).add(new T.Vector3(0.22, 0.070, 0));
    faceDriver(pod, 0.14);
    mesh(pod, dashPodGeo, trim);
    const needles = [-0.073, 0.073].map((x) => {
      mesh(pod, faceGeo, dial, x, 0, 0.0265);
      mesh(pod, bezelGeo, metal, x, 0, 0.03);
      for (let i = 0; i <= 10; i++) {
        const angle = (i - 5) * PI * 0.145;
        mesh(pod, tickGeo, i >= 9 ? red : mark, x + Math.sin(angle) * 0.043, Math.cos(angle) * 0.043, 0.028).rotation.z = -angle;
      }
      return mesh(pod, needleGeo, red, x, 0, 0.031);
    });
    parent.add(pod);
    return { pod, needles };
  }

  B.makeCockpit = function (parent, { mount, eyeY, tilt = 0.38, hiddenInside, gauges = false }) {
    const column = new T.Group(), wheel = new T.Group();
    column.position.copy(mount);
    faceDriver(column, tilt);
    mesh(column, columnGeo, trim);
    mesh(wheel, rimGeo, rubber);
    mesh(wheel, hubGeo, trim);
    mesh(wheel, stripeGeo, stripe);
    for (const angle of [0, PI, -PI / 2]) {
      mesh(wheel, spokeGeo, trim).rotation.z = angle;
      mesh(wheel, inlayGeo, metal).rotation.z = angle;
    }
    column.add(wheel);
    parent.add(column);

    const eye = mount.clone().add(new T.Vector3(-0.58, 0, 0));
    eye.y = eyeY;
    const target = eye.clone().add(new T.Vector3(12, -2.3, 0));
    const instruments = gauges ? makeInstruments(parent, mount) : null;
    let active = null;

    return {
      wheel, eye, target,
      setActive(on) {
        if (active === on) return;
        active = on;
        for (const part of hiddenInside) part.visible = !on;
        if (instruments) instruments.pod.visible = on;
      },
      update(car, angle) {
        wheel.rotation.z = angle;
        if (!active || !instruments) return;
        const arc = (value) => PI * 0.725 * (1 - 2 * Math.max(0, Math.min(1, value)));
        instruments.needles[0].rotation.z = arc(car.speed / 55);
        instruments.needles[1].rotation.z = arc(car.rpm / (car.spec.redline * 1.1));
      },
    };
  };
})(window.BD, window.THREE);
