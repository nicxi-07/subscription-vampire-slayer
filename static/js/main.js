const chartColors = ["#50e3c2", "#ffca5f", "#ff6b8a", "#8ab4ff", "#c084fc", "#67e8a2"];
const lightChartColors = ["#65c9b4", "#d8ac63", "#d87b8f", "#8aa9d9", "#b993d6", "#75c895"];

document.addEventListener("DOMContentLoaded", () => {
    setupThemeToggle();

    const navToggle = document.querySelector("[data-nav-toggle]");
    const navLinks = document.querySelector("[data-nav-links]");

    if (navToggle && navLinks) {
        navToggle.addEventListener("click", () => {
            navLinks.classList.toggle("is-open");
        });
    }

    document.querySelectorAll("[data-edit-toggle]").forEach((button) => {
        button.addEventListener("click", () => {
            const row = document.querySelector(`[data-edit-row="${button.dataset.editToggle}"]`);
            if (row) {
                row.classList.toggle("is-open");
            }
        });
    });

    document.querySelectorAll("[data-instant-form]").forEach((form) => {
        form.addEventListener("submit", () => {
            const button = form.querySelector("button[type='submit']");
            if (button) {
                button.classList.add("is-loading");
            }
        });
    });

    const chartCanvas = document.getElementById("categoryChart");
    if (chartCanvas) {
        try {
            setupCategoryChart(chartCanvas);
            let resizeTimer;
            window.addEventListener("resize", () => {
                clearTimeout(resizeTimer);
                resizeTimer = setTimeout(() => drawPieChart(chartCanvas), 120);
            });
        } catch (error) {
            console.warn("Chart skipped:", error);
        }
    }

    setupSavingsSimulator();
    setupClearDataModal();
});

function setupCategoryChart(canvas) {
    renderLegend(canvas);
    drawPieChart(canvas);

    canvas.addEventListener("mousemove", (event) => {
        const index = getHoveredSlice(canvas, event);
        if (canvas.dataset.activeIndex !== String(index)) {
            canvas.dataset.activeIndex = String(index);
            setLegendActive(index);
            drawPieChart(canvas);
        }
    });

    canvas.addEventListener("mouseleave", () => {
        canvas.dataset.activeIndex = "-1";
        setLegendActive(-1);
        drawPieChart(canvas);
    });
}

function drawPieChart(canvas) {
    const labels = safeJson(canvas.dataset.labels, []);
    const values = safeJson(canvas.dataset.values, []);
    const ctx = canvas.getContext("2d");
    const rect = canvas.getBoundingClientRect();

    if (!ctx || rect.width === 0 || rect.height === 0) {
        return;
    }

    const width = Math.floor(rect.width);
    const height = Math.floor(rect.height);
    const scale = Math.max(2, window.devicePixelRatio || 1);
    const total = values.reduce((sum, value) => sum + Number(value || 0), 0);
    const colors = getChartColors();

    canvas.width = Math.floor(width * scale);
    canvas.height = Math.floor(height * scale);
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.clearRect(0, 0, width, height);
    ctx.textBaseline = "middle";

    const padding = 12;
    const outerRadius = Math.min(width, height) * 0.46;
    const innerRadius = outerRadius * 0.65;
    const centerX = width / 2;
    const centerY = height / 2;
    const activeIndex = Number(canvas.dataset.activeIndex || -1);
    const theme = getThemeColors();

    canvas._chartGeometry = { centerX, centerY, innerRadius, outerRadius, slices: [] };

    if (!total) {
        ctx.beginPath();
        ctx.arc(centerX, centerY, Math.max(70, outerRadius - padding), 0, Math.PI * 2);
        ctx.strokeStyle = "rgba(255,255,255,0.22)";
        ctx.lineWidth = Math.max(22, outerRadius * 0.26);
        ctx.stroke();
        ctx.font = "800 16px Inter, system-ui, sans-serif";
        ctx.fillStyle = theme.text;
        drawCenteredText(ctx, "No category data yet", centerX, centerY);
        return;
    }

    let startAngle = -Math.PI / 2;
    values.forEach((rawValue, index) => {
        const value = Number(rawValue || 0);
        const sliceAngle = (value / total) * Math.PI * 2;
        const endAngle = startAngle + sliceAngle;
        const isActive = index === activeIndex;
        const color = colors[index % colors.length];

        canvas._chartGeometry.slices.push({ startAngle, endAngle, index });

        ctx.save();
        if (isActive) {
            ctx.shadowColor = colorWithAlpha(color, 0.22);
            ctx.shadowBlur = 12;
            ctx.shadowOffsetX = 0;
            ctx.shadowOffsetY = 0;
        }
        drawDonutSlice(ctx, centerX, centerY, outerRadius, innerRadius, startAngle, endAngle);
        ctx.fillStyle = color;
        ctx.fill();
        ctx.restore();

        drawDonutSlice(ctx, centerX, centerY, outerRadius, innerRadius, startAngle, endAngle);
        ctx.strokeStyle = theme.chartBg;
        ctx.lineWidth = 3;
        ctx.stroke();

        startAngle = endAngle;
    });

    ctx.font = "700 13px Inter, system-ui, sans-serif";
    ctx.fillStyle = theme.muted;
    drawCenteredText(ctx, "Monthly", centerX, centerY - 18);
    ctx.font = "900 28px Inter, system-ui, sans-serif";
    ctx.fillStyle = theme.text;
    drawCenteredText(ctx, `₹${total.toFixed(0)}`, centerX, centerY + 15);
}

function renderLegend(canvas) {
    const legend = document.getElementById("categoryLegend");
    if (!legend) {
        return;
    }

    const labels = safeJson(canvas.dataset.labels, []);
    const values = safeJson(canvas.dataset.values, []);
    const total = values.reduce((sum, value) => sum + Number(value || 0), 0);
    const colors = getChartColors();

    legend.innerHTML = "";

    if (!labels.length || !total) {
        const empty = document.createElement("p");
        empty.className = "analytics-legend-empty";
        empty.textContent = "No category data yet";
        legend.appendChild(empty);
        return;
    }

    labels.forEach((label, index) => {
        const value = Number(values[index] || 0);
        const percent = total ? Math.round((value / total) * 100) : 0;
        const color = colors[index % colors.length];
        const row = document.createElement("button");
        row.className = "analytics-legend-row";
        row.type = "button";
        row.dataset.legendIndex = String(index);
        row.style.setProperty("--row-color", color);
        row.innerHTML = `
            <span class="legend-name"><span class="legend-dot"></span><span>${escapeHtml(String(label))}</span></span>
            <span class="legend-amount">₹${value.toFixed(2)}</span>
            <span class="legend-percent">${percent}%</span>
            <span class="legend-progress"><span style="width: ${percent}%"></span></span>
        `;

        row.addEventListener("mouseenter", () => {
            canvas.dataset.activeIndex = String(index);
            setLegendActive(index);
            drawPieChart(canvas);
        });
        row.addEventListener("mouseleave", () => {
            canvas.dataset.activeIndex = "-1";
            setLegendActive(-1);
            drawPieChart(canvas);
        });

        legend.appendChild(row);
    });
}

function getHoveredSlice(canvas, event) {
    const geometry = canvas._chartGeometry;
    if (!geometry) {
        return -1;
    }

    const rect = canvas.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    const dx = x - geometry.centerX;
    const dy = y - geometry.centerY;
    const distance = Math.sqrt(dx * dx + dy * dy);

    if (distance < geometry.innerRadius || distance > geometry.outerRadius) {
        return -1;
    }

    let angle = Math.atan2(dy, dx);
    if (angle < -Math.PI / 2) {
        angle += Math.PI * 2;
    }

    const slice = geometry.slices.find((item) => angle >= item.startAngle && angle <= item.endAngle);
    return slice ? slice.index : -1;
}

function setLegendActive(activeIndex) {
    document.querySelectorAll("[data-legend-index]").forEach((row) => {
        row.classList.toggle("is-active", row.dataset.legendIndex === String(activeIndex));
    });
}

function drawDonutSlice(ctx, centerX, centerY, outerRadius, innerRadius, startAngle, endAngle) {
    ctx.beginPath();
    ctx.arc(centerX, centerY, outerRadius, startAngle, endAngle);
    ctx.arc(centerX, centerY, innerRadius, endAngle, startAngle, true);
    ctx.closePath();
}

function safeJson(value, fallback) {
    try {
        return JSON.parse(value || JSON.stringify(fallback));
    } catch (error) {
        return fallback;
    }
}

function drawCenteredText(ctx, text, x, y) {
    ctx.fillText(text, x - ctx.measureText(text).width / 2, y);
}

function escapeHtml(value) {
    return value
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;")
        .replaceAll("'", "&#039;");
}

function setupSavingsSimulator() {
    const toggles = Array.from(document.querySelectorAll("[data-savings-toggle]"));
    const summary = document.querySelector("[data-savings-summary]");
    const monthTarget = document.querySelector("[data-savings-month]");
    const yearTarget = document.querySelector("[data-savings-year]");
    const countTarget = document.querySelector("[data-savings-count]");

    if (!summary || !monthTarget || !yearTarget || !countTarget) {
        return;
    }

    const state = {
        month: 0,
        year: 0,
    };

    const update = () => {
        const selected = toggles.filter((toggle) => !toggle.checked);
        const totals = selected.reduce(
            (sum, toggle) => {
                const amount = Number(toggle.dataset.amount || 0);
                const cycle = String(toggle.dataset.cycle || "monthly").toLowerCase();
                const yearly = getYearlySaving(amount, cycle);
                return {
                    month: sum.month + yearly / 12,
                    year: sum.year + yearly,
                };
            },
            { month: 0, year: 0 }
        );

        animateCurrency(monthTarget, state.month, totals.month);
        animateCurrency(yearTarget, state.year, totals.year);
        state.month = totals.month;
        state.year = totals.year;
        countTarget.textContent = String(selected.length);
        summary.classList.toggle("has-savings", totals.year > 0);
        summary.classList.toggle("no-savings", totals.year === 0);

        toggles.forEach((toggle) => {
            const row = toggle.closest(".savings-row");
            if (!row) {
                return;
            }
            row.classList.toggle("is-cancelled", !toggle.checked);
        });
    };

    toggles.forEach((toggle) => {
        const row = toggle.closest(".savings-row");
        const savingTarget = row ? row.querySelector("[data-card-saving]") : null;
        const amount = Number(toggle.dataset.amount || 0);
        const cycle = String(toggle.dataset.cycle || "monthly").toLowerCase();
        const monthly = getYearlySaving(amount, cycle) / 12;
        if (savingTarget) {
            savingTarget.textContent = `₹${monthly.toFixed(2)}/mo`;
        }
        toggle.addEventListener("change", update);
    });

    update();
}

function getYearlySaving(amount, cycle) {
    if (cycle === "weekly") {
        return amount * 52;
    }
    if (cycle === "quarterly") {
        return amount * 4;
    }
    if (cycle === "yearly") {
        return amount;
    }
    return amount * 12;
}

function animateCurrency(target, from, to) {
    const duration = 360;
    const start = performance.now();
    const change = to - from;

    const draw = (now) => {
        const progress = Math.min((now - start) / duration, 1);
        const eased = 1 - Math.pow(1 - progress, 3);
        target.textContent = (from + change * eased).toFixed(2);

        if (progress < 1) {
            requestAnimationFrame(draw);
        }
    };

    requestAnimationFrame(draw);
}

function setupThemeToggle() {
    const toggle = document.querySelector("[data-theme-toggle]");
    const root = document.documentElement;

    if (!toggle) {
        return;
    }

    const applyTheme = (theme) => {
        if (theme === "light") {
            root.setAttribute("data-theme", "light");
        } else {
            root.removeAttribute("data-theme");
        }

        localStorage.setItem("svs-theme", theme);
        toggle.setAttribute("aria-label", theme === "light" ? "Switch to dark mode" : "Switch to light mode");

        const chartCanvas = document.getElementById("categoryChart");
        if (chartCanvas) {
            drawPieChart(chartCanvas);
        }
    };

    applyTheme(localStorage.getItem("svs-theme") === "light" ? "light" : "dark");

    toggle.addEventListener("click", () => {
        const nextTheme = root.getAttribute("data-theme") === "light" ? "dark" : "light";
        applyTheme(nextTheme);
    });
}

function getThemeColors() {
    const styles = getComputedStyle(document.documentElement);
    return {
        text: styles.getPropertyValue("--text").trim() || "#ffffff",
        muted: styles.getPropertyValue("--muted").trim() || "#aeb8cf",
        chartBg: styles.getPropertyValue("--chart-card-bg").trim() || "#161b2e",
    };
}

function getChartColors() {
    return document.documentElement.getAttribute("data-theme") === "light" ? lightChartColors : chartColors;
}

function colorWithAlpha(hex, alpha) {
    const clean = hex.replace("#", "");
    const red = parseInt(clean.slice(0, 2), 16);
    const green = parseInt(clean.slice(2, 4), 16);
    const blue = parseInt(clean.slice(4, 6), 16);
    return `rgba(${red}, ${green}, ${blue}, ${alpha})`;
}

function setupClearDataModal() {
    const modal = document.querySelector("[data-clear-modal]");
    const openButton = document.querySelector("[data-clear-open]");
    const closeButtons = document.querySelectorAll("[data-clear-close]");
    const holdButton = document.querySelector("[data-hold-confirm]");
    const form = document.querySelector("[data-clear-form]");

    if (!modal || !openButton) {
        return;
    }

    const openModal = () => {
        modal.classList.add("is-open");
        modal.setAttribute("aria-hidden", "false");
    };

    const closeModal = () => {
        modal.classList.remove("is-open");
        modal.setAttribute("aria-hidden", "true");
        resetHoldButton(holdButton);
    };

    openButton.addEventListener("click", openModal);
    closeButtons.forEach((button) => button.addEventListener("click", closeModal));
    modal.addEventListener("click", (event) => {
        if (event.target === modal) {
            closeModal();
        }
    });
    document.addEventListener("keydown", (event) => {
        if (event.key === "Escape" && modal.classList.contains("is-open")) {
            closeModal();
        }
    });

    if (!holdButton || !form) {
        return;
    }

    let holdTimer;
    let frameId;
    let startedAt = 0;
    const holdDuration = 2000;

    const startHold = () => {
        if (holdButton.classList.contains("is-holding")) {
            return;
        }
        startedAt = performance.now();
        holdButton.classList.add("is-holding");
        holdButton.style.setProperty("--hold-progress", "0%");

        const tick = (now) => {
            const progress = Math.min((now - startedAt) / holdDuration, 1);
            holdButton.style.setProperty("--hold-progress", `${progress * 100}%`);
            if (progress < 1) {
                frameId = requestAnimationFrame(tick);
            }
        };

        frameId = requestAnimationFrame(tick);
        holdTimer = window.setTimeout(() => {
            form.submit();
        }, holdDuration);
    };

    const cancelHold = () => {
        window.clearTimeout(holdTimer);
        cancelAnimationFrame(frameId);
        resetHoldButton(holdButton);
    };

    holdButton.addEventListener("pointerdown", startHold);
    holdButton.addEventListener("pointerup", cancelHold);
    holdButton.addEventListener("pointerleave", cancelHold);
    holdButton.addEventListener("pointercancel", cancelHold);
}

function resetHoldButton(button) {
    if (!button) {
        return;
    }
    button.classList.remove("is-holding");
    button.style.setProperty("--hold-progress", "0%");
}
