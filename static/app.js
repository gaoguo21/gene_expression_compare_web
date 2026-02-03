let currentFileId = null;

const fileInput = document.getElementById("file");
const loadBtn = document.getElementById("load-btn");
const statusEl = document.getElementById("status");
const samplesCard = document.getElementById("samples-card");
const samplesList = document.getElementById("samples-list");
const exportBtn = document.getElementById("export-btn");
const methodSelect = document.getElementById("method");

function setStatus(message, isError = false) {
  statusEl.textContent = message;
  statusEl.classList.toggle("error", isError);
}

function renderSamples(samples) {
  samplesList.innerHTML = "";
  samples.forEach((name) => {
    const row = document.createElement("div");
    row.className = "sample-row";

    const label = document.createElement("div");
    label.className = "sample-name";
    label.textContent = name;

    const select = document.createElement("select");
    select.className = "sample-select";
    [
      { value: "ignore", label: "Ignore" },
      { value: "A", label: "Group A" },
      { value: "B", label: "Group B" },
    ].forEach((opt) => {
      const option = document.createElement("option");
      option.value = opt.value;
      option.textContent = opt.label;
      select.appendChild(option);
    });

    row.appendChild(label);
    row.appendChild(select);
    samplesList.appendChild(row);
  });
}

function getGroupMap() {
  const map = {};
  Array.from(samplesList.querySelectorAll(".sample-row")).forEach((row) => {
    const name = row.querySelector(".sample-name").textContent;
    const val = row.querySelector("select").value;
    if (val === "A" || val === "B") {
      map[name] = val;
    }
  });
  return map;
}

loadBtn.addEventListener("click", async () => {
  setStatus("");
  samplesCard.classList.add("hidden");
  currentFileId = null;

  const file = fileInput.files[0];
  if (!file) {
    setStatus("Please select a CSV file first.", true);
    return;
  }

  const formData = new FormData();
  formData.append("file", file);

  loadBtn.disabled = true;
  loadBtn.textContent = "Loading...";
  try {
    const res = await fetch("/columns", { method: "POST", body: formData });
    const data = await res.json();
    if (!res.ok) {
      setStatus(data.error || "Failed to read file.", true);
      return;
    }
    currentFileId = data.file_id;
    renderSamples(data.sample_cols || []);
    samplesCard.classList.remove("hidden");
    setStatus(`Loaded ${data.sample_cols.length} samples.`);
  } catch (err) {
    setStatus(`Error: ${err.message}`, true);
  } finally {
    loadBtn.disabled = false;
    loadBtn.textContent = "Load samples";
  }
});

exportBtn.addEventListener("click", async () => {
  setStatus("");
  if (!currentFileId) {
    setStatus("Upload a file first.", true);
    return;
  }

  const groupMap = getGroupMap();
  if (!Object.values(groupMap).includes("A") || !Object.values(groupMap).includes("B")) {
    setStatus("Assign at least one sample to Group A and Group B.", true);
    return;
  }

  exportBtn.disabled = true;
  exportBtn.textContent = "Running...";
  try {
    const res = await fetch("/export", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        file_id: currentFileId,
        group_map: groupMap,
        method: methodSelect.value,
      }),
    });

    if (!res.ok) {
      const data = await res.json();
      setStatus(data.error || "Export failed.", true);
      return;
    }

    const blob = await res.blob();
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "de_results.csv";
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.URL.revokeObjectURL(url);
    setStatus("Comparison complete.");
  } catch (err) {
    setStatus(`Error: ${err.message}`, true);
  } finally {
    exportBtn.disabled = false;
    exportBtn.textContent = "Run comparison + export CSV";
  }
});
