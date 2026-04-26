import { mockRooms, getRandomMutation } from './mock-engine.js';

const roomsLayer = document.getElementById('rooms-layer');
const logFeed = document.getElementById('log-feed');
const valFitness = document.getElementById('val-fitness');
const valIterations = document.getElementById('val-iterations');
const valTemp = document.getElementById('val-temp');

let iterations = 4201;
let fitness = 0.942;
let temp = 0.024;
let isRunning = true;

function renderRooms(rooms) {
    roomsLayer.innerHTML = '';
    rooms.forEach(room => {
        const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
        
        const rect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
        rect.setAttribute('x', room.x);
        rect.setAttribute('y', room.y);
        rect.setAttribute('width', room.w);
        rect.setAttribute('height', room.h);
        rect.setAttribute('class', 'room');
        rect.style.fill = room.color;
        
        const text = document.createElementNS('http://www.w3.org/2000/svg', 'text');
        text.setAttribute('x', room.x + room.w/2);
        text.setAttribute('y', room.y + room.h/2);
        text.setAttribute('text-anchor', 'middle');
        text.setAttribute('class', 'room-label');
        text.textContent = room.name;
        
        g.appendChild(rect);
        g.appendChild(text);
        roomsLayer.appendChild(g);
    });
}

function addLogEntry(action) {
    const entry = document.createElement('div');
    entry.className = 'log-entry';
    const time = new Date().toLocaleTimeString([], { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' });
    
    const delta = (Math.random() * 0.01).toFixed(4);
    const isPositive = Math.random() > 0.3;
    
    entry.innerHTML = `
        <span class="log-time">[${time}]</span>
        <span class="log-action">${action}</span>
        <span class="log-delta" style="color: ${isPositive ? 'var(--accent-success)' : 'var(--accent-error)'}">
            ${isPositive ? '+' : '-'}${delta}
        </span>
    `;
    
    logFeed.insertBefore(entry, logFeed.firstChild);
    if (logFeed.children.length > 20) {
        logFeed.removeChild(logFeed.lastChild);
    }
}

function updateStats() {
    iterations++;
    fitness += (Math.random() - 0.4) * 0.001;
    temp *= 0.9999;
    
    valIterations.textContent = iterations.toLocaleString();
    valFitness.textContent = fitness.toFixed(4);
    valTemp.textContent = temp.toFixed(5);
}

function loop() {
    if (!isRunning) return;
    
    if (Math.random() > 0.95) {
        addLogEntry(getRandomMutation());
        // Slightly jitter rooms for "evolutionary" feel
        const jittered = mockRooms.map(r => ({
            ...r,
            x: r.x + (Math.random() - 0.5) * 2,
            y: r.y + (Math.random() - 0.5) * 2
        }));
        renderRooms(jittered);
    }
    
    updateStats();
    requestAnimationFrame(loop);
}

// Initial render
renderRooms(mockRooms);
loop();

// Controls
document.getElementById('btn-toggle').addEventListener('click', (e) => {
    isRunning = !isRunning;
    e.target.textContent = isRunning ? 'Pause' : 'Resume';
    if (isRunning) loop();
});

document.getElementById('btn-reset').addEventListener('click', () => {
    iterations = 0;
    fitness = 0.1;
    temp = 1.0;
    logFeed.innerHTML = '';
    renderRooms(mockRooms);
});
