// A tiny stand-in for a VeloCloud Orchestrator, only for tests (labelled SAMPLE data, never a real device).
import http from "node:http";

export function startMock({ username, password }) {
  const state = { version: "6.4.2.0", logins: 0 };
  const edges = [
    { id: 11, name: "SAMPLE-SG-01", serialNumber: "SAMPLE0001", modelNumber: "edge3800", deviceFamily: "EDGE3X00", edgeState: "CONNECTED", activationState: "ACTIVATED", serviceState: "IN_SERVICE", buildNumber: "R6420", lastContact: "2026-12-05T10:00:00.000Z", haState: "UNCONFIGURED", isHub: true, description: "SAMPLE edge" },
    { id: 12, name: "SAMPLE-SG-01", serialNumber: "SAMPLE0002", modelNumber: "edge840", deviceFamily: "EDGE8X0", edgeState: "OFFLINE", activationState: "ACTIVATED", serviceState: "IN_SERVICE", buildNumber: "R6420", lastContact: "2026-12-04T10:00:00.000Z", haState: "UNCONFIGURED", isHub: false },
    { id: 13, name: "SAMPLE-NY-02", serialNumber: "SAMPLE0003", modelNumber: "edge610", deviceFamily: "EDGE6X0", edgeState: "CONNECTED", activationState: "ACTIVATED", buildNumber: "R6420", haState: "UNCONFIGURED", isHub: false },
  ];
  const stack = (n) => [{ name: "Edge Specific Profile", modules: [
    { name: "deviceSettings", data: { routedInterfaces: [{ name: "GE3", segmentId: 0, wanOverlay: "AUTO_DISCOVERED", addressing: { type: "STATIC", cidrIp: `10.${n}.0.2`, netmask: "255.255.255.252", gateway: `10.${n}.0.1` } }],
      lan: { management: { cidrIp: `192.0.2.${n}` } } } },
    { name: "WAN", data: { networks: [{ interface: "GE1", ipAddress: `203.0.113.${n}`, netmask: "255.255.255.0", gateway: "203.0.113.1", name: "SAMPLE-ISP" }] } }] },
    { name: "Enterprise Profile", modules: [{ name: "deviceSettings", data: { routedInterfaces: [{ name: "GE3", addressing: { type: "STATIC", cidrIp: `10.${n}.0.2` } }] } }] }];
  const server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (c) => { body += c; });
    req.on("end", () => {
      const send = (code, data, headers = {}) => { res.writeHead(code, { "Content-Type": "application/json", ...headers }); res.end(JSON.stringify(data)); };
      const json = body ? JSON.parse(body) : {};
      if (req.url === "/portal/rest/login/enterpriseLogin") {
        if (json.username !== username || json.password !== password) return send(401, { error: "bad login" });
        state.logins++;
        return send(200, {}, { "Set-Cookie": "velocloud.session=abc; Path=/; HttpOnly" });
      }
      if (!(req.headers.cookie ?? "").includes("velocloud.session=abc")) return send(401, {});
      if (req.url === "/portal/rest/enterprise/getEnterpriseEdges") return send(200, edges.map((e) => ({ ...e, softwareVersion: state.version })));
      if (req.url === "/portal/rest/edge/getEdgeConfigurationStack") return json.edgeId === 13 ? send(403, { error: "privilege" }) : send(200, stack(json.edgeId));
      send(404, {});
    });
  });
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () =>
    resolve({ url: `http://127.0.0.1:${server.address().port}`, state, stop: () => server.close() })));
}
