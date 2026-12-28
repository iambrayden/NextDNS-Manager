export interface Fingerprint {
  id: string;
  name: string;
  kind: string;
  domains: string[];
}

export const FINGERPRINTS: Fingerprint[] = [
  { id: "roku", name: "Roku", kind: "TV and streaming", domains: ["roku.com", "rokutime.com", "ravm.tv"] },
  { id: "samsung-tv", name: "Samsung TV / SmartThings", kind: "TV and streaming", domains: ["samsungcloudsolution.com", "samsungcloudsolution.net", "samsungotn.net", "samsungacr.com", "samsungqbe.com", "samsungrm.net", "smartthings.com", "samsungcloud.tv"] },
  { id: "lg-tv", name: "LG TV", kind: "TV and streaming", domains: ["lgtvsdp.com", "lgsmartad.com", "lgtvcommon.com", "lgappstv.com", "lge.com"] },
  { id: "vizio", name: "Vizio TV", kind: "TV and streaming", domains: ["vizio.com", "tvinteractive.tv", "vizio.net"] },
  { id: "chromecast", name: "Chromecast / Google TV", kind: "TV and streaming", domains: ["clients3.google.com", "tools.google.com", "androidtvwatsonfe-pa.googleapis.com", "androidtvchannels-pa.googleapis.com"] },
  { id: "firetv", name: "Amazon Fire TV", kind: "TV and streaming", domains: ["fireoscaptiveportal.com", "amazonvideo.com", "firetvcaptiveportal.com", "aiv-cdn.net", "aiv-delivery.net"] },
  { id: "apple-tv", name: "Apple TV", kind: "TV and streaming", domains: ["play.itunes.apple.com", "tv.apple.com", "uts-api.itunes.apple.com"] },
  { id: "apple", name: "Apple device (iPhone, iPad, Mac)", kind: "Phones and computers", domains: ["apple.com", "icloud.com", "mzstatic.com", "push.apple.com", "apple-cloudkit.com", "icloud-content.com"] },
  { id: "android", name: "Android phone or tablet", kind: "Phones and computers", domains: ["connectivitycheck.gstatic.com", "connectivitycheck.android.com", "android.clients.google.com", "mtalk.google.com", "play.googleapis.com", "android.googleapis.com"] },
  { id: "windows", name: "Windows PC", kind: "Phones and computers", domains: ["msftconnecttest.com", "msftncsi.com", "windowsupdate.com", "wns.windows.com", "settings-win.data.microsoft.com", "delivery.mp.microsoft.com"] },
  { id: "alexa", name: "Amazon Echo / Alexa", kind: "Smart home", domains: ["amazonalexa.com", "alexa.amazon.com", "avs-alexa-na.amazon.com", "device-metrics-us.amazon.com", "device-messaging-na.amazon.com", "amcs-tachyon.com"] },
  { id: "nest", name: "Google Nest", kind: "Smart home", domains: ["nest.com", "nestlabs.com", "home.nest.com", "dropcam.com"] },
  { id: "ring", name: "Ring", kind: "Smart home", domains: ["ring.com", "ring.devices.a2z.com"] },
  { id: "sonos", name: "Sonos", kind: "Smart home", domains: ["sonos.com", "sonos.net"] },
  { id: "hue", name: "Philips Hue", kind: "Smart home", domains: ["meethue.com"] },
  { id: "tuya", name: "Tuya / Smart Life", kind: "Smart home", domains: ["tuyaus.com", "tuyaeu.com", "tuya.com", "tuyacn.com"] },
  { id: "wyze", name: "Wyze", kind: "Smart home", domains: ["wyze.com", "wyzecam.com"] },
  { id: "tplink", name: "TP-Link Kasa / Tapo", kind: "Smart home", domains: ["tplinkcloud.com", "tplinknbu.com", "tplinkra.com", "tplinkdns.com"] },
  { id: "ecobee", name: "ecobee", kind: "Smart home", domains: ["ecobee.com"] },
  { id: "myq", name: "myQ garage", kind: "Smart home", domains: ["myq-cloud.com", "myqdevice.com"] },
  { id: "homeassistant", name: "Home Assistant", kind: "Smart home", domains: ["home-assistant.io", "nabucasa.com"] },
  { id: "esp", name: "ESP / Tasmota / ESPHome gadget", kind: "Smart home", domains: ["esphome.io", "tasmota.com", "espressif.com"] },
  { id: "xbox", name: "Xbox", kind: "Gaming", domains: ["xboxlive.com", "xbox.com", "xboxab.com"] },
  { id: "playstation", name: "PlayStation", kind: "Gaming", domains: ["playstation.net", "playstation.com", "sonyentertainmentnetwork.com"] },
  { id: "nintendo", name: "Nintendo Switch", kind: "Gaming", domains: ["nintendo.net", "nintendo.com", "nintendowifi.net"] },
  { id: "steam", name: "Steam (PC or Steam Deck)", kind: "Gaming", domains: ["steampowered.com", "steamcontent.com", "steamserver.net", "steamstatic.com"] },
  { id: "quest", name: "Meta Quest", kind: "Gaming", domains: ["oculus.com", "oculuscdn.com"] },
  { id: "unifi", name: "UniFi gear", kind: "Infrastructure", domains: ["ui.com", "ubnt.com", "svc.ui.com"] },
  { id: "synology", name: "Synology NAS", kind: "Infrastructure", domains: ["synology.com", "quickconnect.to", "synology.me"] },
  { id: "proxmox", name: "Proxmox host", kind: "Infrastructure", domains: ["proxmox.com"] },
  { id: "plex", name: "Plex server or client", kind: "Infrastructure", domains: ["plex.tv", "plex.direct"] },
  { id: "docker", name: "Docker host", kind: "Infrastructure", domains: ["docker.io", "registry-1.docker.io", "ghcr.io"] },
  { id: "linux", name: "Linux server", kind: "Infrastructure", domains: ["ubuntu.com", "debian.org", "archlinux.org", "fedoraproject.org"] },
  { id: "printer-hp", name: "HP printer", kind: "Printers", domains: ["hpeprint.com", "hpconnected.com", "hpsmart.com"] },
  { id: "printer-epson", name: "Epson printer", kind: "Printers", domains: ["epsonconnect.com", "epson.net"] },
  { id: "printer-brother", name: "Brother printer", kind: "Printers", domains: ["brother.com", "brother.co.jp"] },
  { id: "tesla", name: "Tesla", kind: "Other", domains: ["tesla.com", "teslamotors.com", "tesla.services"] },
];

const SUFFIXES: [string, Fingerprint][] = FINGERPRINTS.flatMap((f) => f.domains.map((d) => [d, f] as [string, Fingerprint])).sort(
  (a, b) => b[0].length - a[0].length,
);

export function matchFingerprint(domain: string): Fingerprint | null {
  const d = domain.toLowerCase().replace(/\.$/, "");
  for (const [suffix, fp] of SUFFIXES) {
    if (d === suffix || d.endsWith(`.${suffix}`)) return fp;
  }
  return null;
}
