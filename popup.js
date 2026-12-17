document.addEventListener('DOMContentLoaded', () => {
    const searchBtn = document.getElementById('searchBtn');
    const clearBtn = document.getElementById('clearBtn');
    const searchInput = document.getElementById('searchInput');
    const prevBtn = document.getElementById('prevBtn');
    const nextBtn = document.getElementById('nextBtn');
    const matchCount = document.getElementById('matchCount');
    const navControls = document.getElementById('navControls');

    let lastSearchedQuery = "";

    // Pega o estado atual se a aba já estiver com a busca ativa
    chrome.tabs.query({ active: true, currentWindow: true }, function (tabs) {
        if (tabs.length === 0) return;
        chrome.tabs.sendMessage(tabs[0].id, { action: "getState" }, function (response) {
            if (chrome.runtime.lastError) {
                // Script não injetado ou sem estado, ignorar
            } else if (response && response.total > 0) {
                navControls.style.visibility = 'visible';
                matchCount.textContent = `${response.current}/${response.total}`;
                if (response.query) {
                    searchInput.value = response.query;
                    lastSearchedQuery = response.query;
                }
            }
        });
    });

    chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
        if (request.action === "updateCount") {
            navControls.style.visibility = 'visible';
            matchCount.textContent = `${request.current}/${request.total}`;
            if (request.total === 0) {
                matchCount.textContent = `0/0`;
            }
        }
    });

    function sendMessageToTab(action, terms) {
        chrome.tabs.query({ active: true, currentWindow: true }, function (tabs) {
            if (tabs.length === 0) return;
            const tabId = tabs[0].id;

            chrome.tabs.sendMessage(tabId, { action: action, terms: terms }, function (response) {
                if (chrome.runtime.lastError && action === "search") {
                    chrome.scripting.executeScript({
                        target: { tabId: tabId },
                        files: ['content.js']
                    }, () => {
                        if (!chrome.runtime.lastError) {
                            chrome.tabs.sendMessage(tabId, { action: action, terms: terms });
                        }
                    });
                }
            });
        });
    }

    function executeSearch() {
        const query = searchInput.value;
        const terms = getSearchTerms(query);
        lastSearchedQuery = query;
        navControls.style.visibility = 'hidden';
        matchCount.textContent = '0/0';
        sendMessageToTab("search", terms);
    }

    function clearSearch() {
        searchInput.value = '';
        lastSearchedQuery = '';
        navControls.style.visibility = 'hidden';
        sendMessageToTab("clear", []);
    }

    function navigate(direction) {
        sendMessageToTab(direction, []);
    }

    searchBtn.addEventListener('click', executeSearch);
    clearBtn.addEventListener('click', clearSearch);
    prevBtn.addEventListener('click', () => navigate("prev"));
    nextBtn.addEventListener('click', () => navigate("next"));

    searchInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
            e.preventDefault(); // Evita reloads estranhos em alguns contextos
            if (e.shiftKey) {
                navigate("prev");
            } else {
                if (navControls.style.visibility === 'visible' && searchInput.value === lastSearchedQuery && lastSearchedQuery.trim() !== "") {
                    navigate("next");
                } else {
                    executeSearch();
                }
            }
        }
    });

    function getSearchTerms(query) {
        let terms = [];
        let regex = /\(([^)]+)\)|([^,\s]+)/g;
        let match;
        while ((match = regex.exec(query)) !== null) {
            if (match[1]) {
                terms.push(match[1].trim());
            } else if (match[2]) {
                terms.push(match[2].trim());
            }
        }
        return [...new Set(terms)].filter(t => t.length > 0);
    }
});
