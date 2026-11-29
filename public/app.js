const navItems = [
    { href: "index.html", icon: "&#8962;", label: "Home" },
    { href: "helpline.html", icon: "&#9742;", label: "Helpline" },
    { href: "websites.html", icon: "&#127760;", label: "Websites" },
    { href: "location.html", icon: "&#128205;", label: "Share" },
    { href: "about.html", icon: "&#128101;", label: "About" }
];

const state = {
    config: null,
    isSosActive: false,
    isDispatching: false,
    oscillator: null,
    sirenInterval: null,
    audioContext: null,
    deferredPrompt: null
};

const defaultConfig = {
    contacts: [],
    latestLocation: null,
    alerts: [],
    helplines: [
        { name: "National Emergency", number: "112" },
        { name: "Women Helpline", number: "181" },
        { name: "Child Helpline", number: "1098" }
    ],
    websites: [
        { name: "Emergency Response Support System (112)", url: "https://www.mha.gov.in/emergency-response-support-system-erss" },
        { name: "Women Helpline (181)", url: "https://wcd.gov.in/women/help" },
        { name: "National Commission for Women", url: "https://ncw.nic.in/" },
        { name: "Report Cyber Crime", url: "https://cybercrime.gov.in/" },
        { name: "Kolkata Police", url: "https://www.kolkatapolice.gov.in/" },
        { name: "Stop Violence Against Women", url: "https://www.stopvaw.org/" }
    ],
    team: [
        {
            role: "Team Leader",
            name: "Amit Mistry"
        },
        {
            role: "Back-end Developer",
            name: "Soumyadipta Dey"
        },
        {
            role: "Front-end Developer",
            name: "Arpan Das"
        },
        {
            role: "Poster Designer",
            name: "Sohini Mukherjee"
        }
    ]
};

function escapeHtml(value) {
    return String(value ?? "")
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;")
        .replaceAll("'", "&#39;");
}

function safeHttpUrl(value) {
    try {
        const url = new URL(String(value));
        return url.protocol === "http:" || url.protocol === "https:" ? url.href : null;
    } catch {
        return null;
    }
}

function setStatus(targetId, type, message) {
    const el = document.getElementById(targetId);
    if (!el) {
        return;
    }

    const allowedTypes = new Set(["info", "success", "warning", "danger"]);
    const box = document.createElement("div");
    box.className = `alert-box alert-${allowedTypes.has(type) ? type : "info"}`;
    box.textContent = String(message ?? "");
    el.replaceChildren(box);
}

async function api(path, options = {}) {
    const apiUrl = new URL(String(path).replace(/^\/+/, ""), document.baseURI);
    const response = await fetch(apiUrl, {
        headers: {
            "Content-Type": "application/json",
            ...(options.headers || {})
        },
        ...options
    });
    const text = await response.text();
    let data = null;
    if (text) {
        try {
            data = JSON.parse(text);
        } catch {
            const error = new Error("The server returned an unreadable response.");
            error.status = response.status;
            throw error;
        }
    }

    if (!response.ok) {
        const error = new Error(data?.error || `Request failed with status ${response.status}`);
        error.status = response.status;
        throw error;
    }

    return data;
}

function isAndroidApp() {
    return !!(window.AndroidBridge && typeof window.AndroidBridge.sendSms === "function");
}

function cloneConfig(config) {
    return JSON.parse(JSON.stringify(config));
}

function normalizeContactsList(contacts) {
    const seen = new Set();
    return (Array.isArray(contacts) ? contacts : [])
        .filter((contact) => {
            if (!contact) {
                return false;
            }
            const phone = normalizePhone(contact.phone);
            return phone.length >= 7 && phone.length <= 15;
        })
        .filter((contact) => {
            const phone = normalizePhone(contact.phone);
            if (seen.has(phone)) {
                return false;
            }
            seen.add(phone);
            return true;
        })
        .slice(0, 4);
}

function loadLocalConfig() {
    const raw = localStorage.getItem("sudarshana-config");
    if (!raw) {
        return cloneConfig(defaultConfig);
    }

    try {
        const parsed = JSON.parse(raw);
        return {
            ...cloneConfig(defaultConfig),
            ...parsed,
            contacts: normalizeContactsList(Array.isArray(parsed.contacts)
                ? parsed.contacts
                : (parsed.contact ? [parsed.contact] : [])),
            alerts: Array.isArray(parsed.alerts) ? parsed.alerts : [],
            helplines: Array.isArray(parsed.helplines) ? parsed.helplines : cloneConfig(defaultConfig.helplines),
            websites: Array.isArray(parsed.websites) ? parsed.websites : cloneConfig(defaultConfig.websites),
            team: Array.isArray(parsed.team) ? parsed.team : cloneConfig(defaultConfig.team)
        };
    } catch {
        return cloneConfig(defaultConfig);
    }
}

function saveLocalConfig(config) {
    localStorage.setItem("sudarshana-config", JSON.stringify(config));
}

function setConfigState(config) {
    const source = config && typeof config === "object" ? config : {};
    state.config = cloneConfig({
        ...cloneConfig(defaultConfig),
        ...source,
        contacts: normalizeContactsList(source.contacts),
        alerts: Array.isArray(source.alerts) ? source.alerts : [],
        helplines: Array.isArray(source.helplines) ? source.helplines : defaultConfig.helplines,
        websites: Array.isArray(source.websites) ? source.websites : defaultConfig.websites,
        team: Array.isArray(source.team) ? source.team : defaultConfig.team
    });
    saveLocalConfig(state.config);
    return state.config;
}

function syncConfigFromMutation(path, result) {
    const current = state.config ? cloneConfig(state.config) : loadLocalConfig();

    if (path === "/api/contact" && result.contacts !== undefined) {
        current.contacts = Array.isArray(result.contacts) ? result.contacts : [];
    }

    if (path === "/api/location" && result.location) {
        current.latestLocation = result.location;
    }

    if (path === "/api/sos" && result.alert) {
        current.contacts = Array.isArray(result.contacts) ? result.contacts : current.contacts;
        current.alerts = [result.alert, ...(Array.isArray(current.alerts) ? current.alerts : [])].slice(0, 25);
    }

    return setConfigState(current);
}

async function localApi(path, options = {}) {
    const method = (options.method || "GET").toUpperCase();
    const body = options.body ? JSON.parse(options.body) : {};
    const config = loadLocalConfig();

    if (path === "/api/config" && method === "GET") {
        return config;
    }

    if (path === "/api/contact" && method === "PUT") {
        const name = String(body.name || "").trim();
        if (!name || !String(body.phone || "").trim()) {
            throw new Error("Name and phone are required.");
        }
        if (name.length > 64) {
            throw new Error("Contact names must be 64 characters or fewer.");
        }

        const contacts = Array.isArray(config.contacts) ? config.contacts : [];
        if (contacts.length >= 4) {
            throw new Error("You can save up to 4 emergency contacts only.");
        }

        const normalizedPhone = normalizePhone(body.phone);
        if (normalizedPhone.length < 7 || normalizedPhone.length > 15) {
            throw new Error("A valid phone number is required.");
        }

        if (contacts.some((contact) => normalizePhone(contact.phone) === normalizedPhone)) {
            throw new Error("This contact is already saved.");
        }

        const newContact = {
            name,
            phone: String(body.phone || "").trim()
        };
        config.contacts = [...contacts, newContact];
        saveLocalConfig(config);
        return { message: "Contact saved.", contacts: config.contacts };
    }

    if (path === "/api/contact" && method === "DELETE") {
        const normalizedPhone = normalizePhone(body.phone);
        config.contacts = (Array.isArray(config.contacts) ? config.contacts : []).filter(
            (contact) => normalizePhone(contact.phone) !== normalizedPhone
        );
        saveLocalConfig(config);
        return { message: "Contact removed.", contacts: config.contacts };
    }

    if (path === "/api/location" && method === "POST") {
        const latitude = Number(body.latitude);
        const longitude = Number(body.longitude);
        if (!Number.isFinite(latitude) || !Number.isFinite(longitude)
            || latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) {
            throw new Error("Enter a valid latitude and longitude.");
        }

        config.latestLocation = {
            latitude,
            longitude,
            updatedAt: new Date().toISOString()
        };
        saveLocalConfig(config);
        return { message: "Location saved.", location: config.latestLocation };
    }

    if (path === "/api/sos" && method === "POST") {
        const alert = {
            id: `${Date.now()}`,
            timestamp: new Date().toISOString(),
            source: body.source || "manual",
            location: body.location || config.latestLocation || null
        };
        config.alerts = [alert, ...(Array.isArray(config.alerts) ? config.alerts : [])].slice(0, 25);
        saveLocalConfig(config);
        return {
            message: "SOS saved.",
            alert,
            contacts: config.contacts,
            totalAlerts: config.alerts.length
        };
    }

    throw new Error("This action is not available offline.");
}

async function loadConfig() {
    if (!state.config) {
        try {
            setConfigState(await api("/api/config"));
        } catch {
            setConfigState(await localApi("/api/config"));
        }
    }
    return state.config;
}

async function appApi(path, options = {}) {
    try {
        const result = await api(path, options);
        if (path === "/api/config") {
            setConfigState(result);
        } else if (path.startsWith("/api/")) {
            syncConfigFromMutation(path, result);
        }
        return result;
    } catch (error) {
        if (error.status && error.status !== 404) {
            throw error;
        }

        const result = await localApi(path, options);
        if (path === "/api/config") {
            setConfigState(result);
        } else if (path.startsWith("/api/")) {
            syncConfigFromMutation(path, result);
        }
        return result;
    }
}

function renderNav(activePath) {
    const nav = document.getElementById("bottom-nav");
    if (!nav) {
        return;
    }

    nav.innerHTML = navItems
        .map((item) => {
            const active = activePath.endsWith(item.href) || (activePath === "/" && item.href === "index.html");
            return `
                <a href="${item.href}" class="${active ? "active" : ""}"${active ? ' aria-current="page"' : ""}>
                    <span class="nav-icon">${item.icon}</span>
                    <span>${item.label}</span>
                </a>`;
        })
        .join("");
}

function initInstallPrompt() {
    const card = document.getElementById("install-card");
    const button = document.getElementById("install-app");
    if (!card || !button) {
        return;
    }

    if (isAndroidApp()) {
        card.classList.remove("visible");
        return;
    }

    window.addEventListener("beforeinstallprompt", (event) => {
        event.preventDefault();
        state.deferredPrompt = event;
        card.classList.add("visible");
    });

    button.addEventListener("click", async () => {
        if (!state.deferredPrompt) {
            setStatus("status", "info", "Open this in Chrome and use Add to Home screen.");
            return;
        }

        state.deferredPrompt.prompt();
        await state.deferredPrompt.userChoice;
        state.deferredPrompt = null;
        card.classList.remove("visible");
    });

    window.addEventListener("appinstalled", () => {
        card.classList.remove("visible");
    });
}

function registerServiceWorker() {
    if ("serviceWorker" in navigator && !isAndroidApp()) {
        window.addEventListener("load", () => {
            navigator.serviceWorker.register("sw.js?v=3").catch(() => {
            });
        });
    }
}

async function getCurrentPosition() {
    return new Promise((resolve, reject) => {
        if (!navigator.geolocation) {
            reject(new Error("Geolocation is not available on this device."));
            return;
        }

        navigator.geolocation.getCurrentPosition(resolve, (error) => {
            reject(new Error(error.message || "Unable to get your location."));
        }, {
            enableHighAccuracy: true,
            timeout: 10000,
            maximumAge: 0
        });
    });
}

function normalizePhone(phone) {
    let normalized = String(phone || "").replace(/\D/g, "");
    if (normalized && !normalized.startsWith("91")) {
        normalized = `91${normalized}`;
    }
    return normalized;
}

function composeSmsLink(contacts, message) {
    const recipients = (Array.isArray(contacts) ? contacts : [])
        .map((contact) => normalizePhone(contact.phone))
        .filter(Boolean);

    if (recipients.length === 0) {
        throw new Error("No valid emergency contacts are saved.");
    }

    return `sms:${recipients.join(",")}?body=${encodeURIComponent(message)}`;
}

function sendEmergencyMessage(phone, message) {
    const normalizedPhone = normalizePhone(phone);
    if (!normalizedPhone) {
        throw new Error("The saved contact number is invalid.");
    }

    if (window.AndroidBridge && typeof window.AndroidBridge.sendSms === "function") {
        const result = window.AndroidBridge.sendSms(normalizedPhone, message);
        if (result !== "OK") {
            throw new Error(result || "Automatic SMS sending failed.");
        }
        return "sms";
    }

    window.location.href = `sms:${normalizedPhone}?body=${encodeURIComponent(message)}`;
    return "sms-app";
}

function sendEmergencyMessages(contacts, message) {
    const validContacts = (Array.isArray(contacts) ? contacts : []).filter((contact) => normalizePhone(contact.phone));
    if (validContacts.length === 0) {
        throw new Error("No valid emergency contacts are saved.");
    }

    if (window.AndroidBridge && typeof window.AndroidBridge.sendBulkSms === "function") {
        const recipients = validContacts.map((contact) => normalizePhone(contact.phone)).join(",");
        const result = window.AndroidBridge.sendBulkSms(recipients, message);
        if (result !== "OK") {
            throw new Error(result || "Automatic SMS sending failed.");
        }

        return {
            channel: "sms",
            sentCount: validContacts.length
        };
    }

    if (window.AndroidBridge && typeof window.AndroidBridge.sendSms === "function" && validContacts.length === 1) {
        return {
            channel: sendEmergencyMessage(validContacts[0].phone, message),
            sentCount: 1
        };
    }

    window.location.href = composeSmsLink(validContacts, message);

    return {
        channel: "sms-app",
        sentCount: validContacts.length
    };
}

function startSiren() {
    const AudioContextCtor = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextCtor) {
        return;
    }

    try {
        state.audioContext = new AudioContextCtor();
    } catch {
        return;
    }
    state.oscillator = state.audioContext.createOscillator();
    const gainNode = state.audioContext.createGain();
    state.oscillator.connect(gainNode);
    gainNode.connect(state.audioContext.destination);
    state.oscillator.type = "sawtooth";
    state.oscillator.frequency.setValueAtTime(800, state.audioContext.currentTime);
    gainNode.gain.setValueAtTime(0.06, state.audioContext.currentTime);
    state.oscillator.start();

    let frequency = 800;
    state.sirenInterval = setInterval(() => {
        frequency = frequency === 800 ? 1200 : 800;
        state.oscillator.frequency.setValueAtTime(frequency, state.audioContext.currentTime);
    }, 320);
}

function stopSiren() {
    if (state.sirenInterval) {
        clearInterval(state.sirenInterval);
        state.sirenInterval = null;
    }

    if (state.oscillator) {
        state.oscillator.stop();
        state.oscillator = null;
    }

    if (state.audioContext) {
        state.audioContext.close();
        state.audioContext = null;
    }
}

async function initHomePage() {
    const powerBtn = document.getElementById("power-btn");
    if (!powerBtn) {
        return;
    }

    const instructionEl = document.getElementById("instruction");
    const lastAlertEl = document.getElementById("last-alert");
    const contactNameEl = document.getElementById("contact-name-display");
    const alertCountEl = document.getElementById("alert-count");
    const config = await loadConfig();
    const lastAlert = config.alerts[0];
    lastAlertEl.textContent = lastAlert ? new Date(lastAlert.timestamp).toLocaleString() : "No alerts yet";
    contactNameEl.textContent = Array.isArray(config.contacts) && config.contacts.length > 0
        ? `${config.contacts.length} saved`
        : "No contact saved";
    alertCountEl.textContent = String(config.alerts.length);

    powerBtn.addEventListener("click", async () => {
        if (state.isDispatching) {
            if (state.isSosActive) {
                state.isSosActive = false;
                powerBtn.classList.remove("active");
                powerBtn.textContent = "SOS";
                powerBtn.setAttribute("aria-pressed", "false");
                powerBtn.setAttribute("aria-label", "Start an SOS alert");
                instructionEl.textContent = "Sound stopped. The alert flow may still finish.";
                setStatus("status", "info", "Alarm stopped. A message that has already been sent cannot be recalled.");
                stopSiren();
            }
            return;
        }

        if (state.isSosActive) {
            state.isSosActive = false;
            powerBtn.classList.remove("active");
            powerBtn.textContent = "SOS";
            powerBtn.setAttribute("aria-pressed", "false");
            powerBtn.setAttribute("aria-label", "Start an SOS alert");
            instructionEl.textContent = "Tap the button to trigger SOS";
            setStatus("status", "info", "Alarm stopped. A message that has already been sent cannot be recalled.");
            stopSiren();
            return;
        }

        state.isSosActive = true;
        state.isDispatching = true;
        powerBtn.classList.add("active");
        powerBtn.textContent = "LIVE";
        powerBtn.setAttribute("aria-pressed", "true");
        powerBtn.setAttribute("aria-label", "Stop the alarm");
        instructionEl.textContent = "Tap again to stop the alarm";
        setStatus("status", "danger", "SOS started. Trying to send your message now.");
        startSiren();

        try {
            navigator.vibrate?.([500, 200, 500, 200, 500, 200, 500]);
        } catch {
            // Vibration is optional; continue the alert flow without it.
        }

        let location = null;
        try {
            const pos = await getCurrentPosition();
            location = {
                latitude: Number(pos.coords.latitude.toFixed(6)),
                longitude: Number(pos.coords.longitude.toFixed(6))
            };

            await appApi("/api/location", {
                method: "POST",
                body: JSON.stringify(location)
            });
        } catch (error) {
            setStatus("status", "warning", `SOS started, but location could not be taken: ${error.message}`);
        }

        try {
            const result = await appApi("/api/sos", {
                method: "POST",
                body: JSON.stringify({
                    location,
                    source: "home-screen"
                })
            });

            alertCountEl.textContent = String(result.totalAlerts);
            lastAlertEl.textContent = new Date(result.alert.timestamp).toLocaleString();
            const contacts = Array.isArray(result.contacts) ? result.contacts : [];
            const messageLocation = location || config.latestLocation;
            const locationNote = location
                ? "Current location included. "
                : config.latestLocation
                    ? "Using the last saved location, which may be out of date. "
                    : "No location was available. ";

            if (contacts.length > 0) {
                const mapsUrl = messageLocation
                    ? `https://www.google.com/maps?q=${messageLocation.latitude},${messageLocation.longitude}`
                    : "Location unavailable";
                const message = `Sudarshana SOS! I need help. My location: ${mapsUrl}`;

                try {
                    const delivery = sendEmergencyMessages(contacts, message);
                    if (delivery.channel === "sms") {
                        setStatus("status", "danger", `SOS saved. ${locationNote}SMS request submitted to ${delivery.sentCount} contact(s); delivery is not confirmed.`);
                    } else {
                        setStatus("status", "danger", `SOS saved. ${locationNote}SMS app opened; review and send the message.`);
                    }
                } catch (sendError) {
                    state.isSosActive = false;
                    powerBtn.classList.remove("active");
                    powerBtn.textContent = "SOS";
                    powerBtn.setAttribute("aria-pressed", "false");
                    powerBtn.setAttribute("aria-label", "Start an SOS alert");
                    instructionEl.textContent = "Alert flow finished. Tap to try again.";
                    stopSiren();
                    setStatus("status", "warning", `SOS was saved. ${locationNote}Sending failed: ${sendError.message}`);
                }
            } else {
                setStatus("status", "warning", `SOS was saved. ${locationNote}No emergency contacts are saved yet.`);
            }
        } catch (error) {
            setStatus("status", "warning", `SOS started, but saving failed: ${error.message}`);
        }
        state.isDispatching = false;
    });
}

async function initLocationPage() {
    const contactList = document.getElementById("contacts-list");
    if (!contactList) {
        return;
    }

    const nameInput = document.getElementById("contact-name");
    const phoneInput = document.getElementById("contact-phone");
    const locationStamp = document.getElementById("location-stamp");

    async function refresh() {
        const config = await loadConfig();
        const contacts = Array.isArray(config.contacts) ? config.contacts : [];
        const latestLocation = config.latestLocation;

        if (contacts.length === 0) {
            contactList.innerHTML = `<div class="panel"><p class="small-copy">No emergency contact has been saved yet.</p></div>`;
        } else {
            contactList.innerHTML = contacts.map((contact) => `
                <div class="list-item">
                    <div>
                        <strong>${escapeHtml(contact.name)}</strong>
                        <p>${escapeHtml(contact.phone)}</p>
                    </div>
                    <button class="button secondary remove-contact" type="button" data-phone="${escapeHtml(contact.phone)}" aria-label="Remove ${escapeHtml(contact.name)}">Remove</button>
                </div>`).join("");

            contactList.querySelectorAll(".remove-contact").forEach((button) => {
                button.addEventListener("click", async () => {
                    await appApi("/api/contact", {
                        method: "DELETE",
                        body: JSON.stringify({ phone: button.dataset.phone })
                    });
                    await refresh();
                    setStatus("location-status", "success", "Contact removed.");
                });
            });
        }

        locationStamp.textContent = latestLocation
            ? `${latestLocation.latitude}, ${latestLocation.longitude} at ${new Date(latestLocation.updatedAt).toLocaleString()}`
            : "No location saved yet";
    }

    document.getElementById("save-contact").addEventListener("click", async () => {
        const name = nameInput.value.trim();
        const phone = phoneInput.value.trim();

        if (!name || !phone) {
            setStatus("location-status", "warning", "Enter both name and phone number.");
            return;
        }

        const result = await appApi("/api/contact", {
            method: "PUT",
            body: JSON.stringify({ name, phone })
        });

        nameInput.value = "";
        phoneInput.value = "";
        await refresh();
        setStatus("location-status", "success", `${result.contacts.length} contact(s) saved.`);
    });

    document.getElementById("get-location-btn").addEventListener("click", async () => {
        setStatus("location-status", "info", "Getting your live location...");

        try {
            const pos = await getCurrentPosition();
            const location = {
                latitude: Number(pos.coords.latitude.toFixed(6)),
                longitude: Number(pos.coords.longitude.toFixed(6))
            };

            const result = await appApi("/api/location", {
                method: "POST",
                body: JSON.stringify(location)
            });

            await refresh();
            setStatus("location-status", "success", "Location saved.");
        } catch (error) {
            setStatus("location-status", "warning", error.message);
        }
    });

    document.getElementById("share-contact").addEventListener("click", async () => {
        const config = await loadConfig();

        const contacts = Array.isArray(config.contacts) ? config.contacts : [];
        if (contacts.length === 0) {
            setStatus("location-status", "warning", "Save at least one emergency contact first.");
            return;
        }

        if (!config.latestLocation) {
            setStatus("location-status", "warning", "Get your live location first.");
            return;
        }

        const { latitude, longitude } = config.latestLocation;
        const url = `https://www.google.com/maps?q=${latitude},${longitude}`;
        const message = `Sudarshana location update: ${url}`;
        try {
            const delivery = sendEmergencyMessages(contacts, message);
            if (delivery.channel === "sms") {
                setStatus("location-status", "success", `SMS request submitted to ${delivery.sentCount} contact(s); delivery is not confirmed.`);
            } else {
                setStatus("location-status", "success", "SMS app opened.");
            }
        } catch (error) {
            setStatus("location-status", "warning", error.message);
        }
    });

    await refresh();
}

async function initHelplinePage() {
    const list = document.getElementById("helpline-list");
    if (!list) {
        return;
    }

    const config = await loadConfig();
    list.innerHTML = config.helplines
        .map((item) => `
            <a class="list-item" href="tel:${encodeURIComponent(item.number)}">
                <div>
                    <strong>${escapeHtml(item.number)}</strong>
                    <p>${escapeHtml(item.name)}</p>
                </div>
                <span class="pill">Tap to call</span>
            </a>`)
        .join("");
}

async function initWebsitesPage() {
    const list = document.getElementById("website-list");
    if (!list) {
        return;
    }

    const config = await loadConfig();
    list.innerHTML = config.websites
        .map((item) => {
            const url = safeHttpUrl(item.url);
            if (!url) {
                return "";
            }

            return `
            <a class="list-item" href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">
                <div>
                    <strong>${escapeHtml(item.name)}</strong>
                    <p>${escapeHtml(item.url)}</p>
                </div>
                <span class="pill">Open</span>
            </a>`;
        })
        .join("");
}

async function initAboutPage() {
    const list = document.getElementById("team-list");
    if (!list) {
        return;
    }

    const config = await loadConfig();
    list.innerHTML = config.team
        .map((member) => `
            <article class="list-item team-link">
                <div>
                    <strong>${escapeHtml(member.role)}</strong>
                    <p>${escapeHtml(member.name)}</p>
                </div>
            </article>`)
        .join("");
}

document.addEventListener("DOMContentLoaded", async () => {
    renderNav(window.location.pathname);
    initInstallPrompt();
    registerServiceWorker();

    try {
        await Promise.all([
            initHomePage(),
            initLocationPage(),
            initHelplinePage(),
            initWebsitesPage(),
            initAboutPage()
        ]);
    } catch (error) {
        const fallbackStatus = document.getElementById("status") || document.getElementById("location-status");
        if (fallbackStatus) {
            setStatus(fallbackStatus.id, "warning", error.message);
        }
    }
});
