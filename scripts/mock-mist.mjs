// A tiny stand-in for the Juniper Mist API, only for tests (SAMPLE data, never a real device).
import http from "node:http";

export function startMistMock({ org, token }) {
  const devices = [
    { id: "ap1", mac: "5c5b35000001", name: "SAMPLE-AP-1", type: "ap", model: "AP45", serial: "SAMPLEAP1", ip: "192.0.2.50", version: "0.14.1", status: "connected", site_id: "s1", num_clients: 4 },
    { id: "vc1", mac: "ac78d1000001", name: "SAMPLE-VC-1", type: "switch", model: "EX4300-48P", serial: "SAMPLEVC0", ip: "192.0.2.60", version: "22.4R3", status: "connected", site_id: "s1",
      cpu_stat: { idle: 90 }, module_stat: [
        { fpc_idx: 0, serial: "SAMPLEVC0", mac: "ac78d1000001", model: "EX4300-48P", vc_role: "master", vc_state: "present", version: "22.4R3", temperatures: [{ name: "CPU", celsius: 41 }] },
        { fpc_idx: 1, serial: "SAMPLEVC1", mac: "ac78d1000002", model: "EX4300-48P", vc_role: "backup", vc_state: "present", version: "22.4R3" },
        { fpc_idx: 2, serial: "SAMPLEVC2", mac: "ac78d1000003", model: "EX4300-24T", vc_role: "linecard", vc_state: "present", version: "22.4R3" }] },
    { id: "sw2", mac: "ac78d1000009", name: "SAMPLE-SW-2", type: "switch", model: "EX2300-24T", serial: "SAMPLESW2", ip: "192.0.2.61", version: "22.4R3", status: "disconnected", module_stat: [{ fpc_idx: 0, serial: "SAMPLESW2", model: "EX2300-24T", vc_role: "master" }] },
  ];
  const ports = [{ mac: "ac78d1000001", port_id: "ge-0/0/1", up: true, speed: 1000, full_duplex: true, rx_errors: 3, tx_errors: 0, rx_bps: 2000, tx_bps: 4000 },
    { mac: "ac78d1000001", port_id: "ge-1/0/2", up: false, speed: 0, full_duplex: false, rx_errors: 0, tx_errors: 1 }];
  const state = { calls: 0, urls: [] };
  const server = http.createServer((req, res) => {
    const send = (code, data) => { res.writeHead(code, { "Content-Type": "application/json" }); res.end(JSON.stringify(data)); };
    state.calls++; state.urls.push(req.url);
    if (req.headers.authorization !== `Token ${token}`) return send(401, { detail: "Authentication credentials were not provided." });
    const path = req.url.split("?")[0];
    if (path === `/api/v1/orgs/${org}/stats/devices`) return send(200, devices);
    if (path === `/api/v1/orgs/${org}/inventory`) return send(200, devices.filter((d) => d.type === "switch").flatMap((d) => (d.module_stat ?? []).map((m) => ({ serial: m.serial, mac: m.mac, model: m.model, vc_mac: d.mac }))));
    if (path === `/api/v1/orgs/${org}/stats/ports/search`) return send(200, { results: ports, total: 2 });
    send(404, {});
  });
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve({ url: `http://127.0.0.1:${server.address().port}`, state, stop: () => server.close() })));
}
