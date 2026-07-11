/* ==========================================================================
   Gomoku2 — 五子棋遊戲邏輯
   架構：HTML + JS + CSS + SVG
   功能：單人對戰(初/中/高級 AI) + 雙人對戰
   視角：由上往下俯瞰
   ========================================================================== */

(function () {
  "use strict";

  /* ---- 棋盤常數 ---- */
  const BOARD_SIZE = 15;          // 15x15 標準棋盤
  const CELL_SIZE = 42;           // 格距（px）
  const MARGIN = 36;              // 邊界到第一條線
  const STONE_RADIUS = 18;        // 棋子半徑
  const SVG_NS = "http://www.w3.org/2000/svg";

  /* ---- 棋子狀態 ---- */
  const EMPTY = 0;
  const BLACK = 1;
  const WHITE = 2;

  /* ---- 方向向量（水平、垂直、左斜、右斜）---- */
  const DIRECTIONS = [
    [0, 1],   // 水平
    [1, 0],   // 垂直
    [1, 1],   // 左上→右下
    [1, -1],  // 左下→右上
  ];

  /* ---- 遊戲狀態 ---- */
  let grid = [];                  // 二維陣列存放棋子
  let moveStack = [];             // 歷史紀錄（供悔棋）
  let currentPlayer = BLACK;      // 當前回合
  let isGameOver = false;
  let gameMode = "single";        // "single" | "pvp"
  let aiLevel = "easy";           // "easy" | "medium" | "hard"
  let aiBusy = false;             // AI 思考中旗標

  /* ---- DOM 元素 ---- */
  let boardSvg, gridLayer, starLayer, pieceLayer, markLayer, statusBar, difficultyBlock;

  /* ==========================================================================
     工具函式
     ========================================================================== */

  /** 座標索引轉 SVG 像素 */
  function toPixel(index) {
    return MARGIN + index * CELL_SIZE;
  }

  /** 建立 SVG 元素 */
  function createSvgElement(tag, attributes) {
    const node = document.createElementNS(SVG_NS, tag);
    for (const key in attributes) {
      node.setAttribute(key, attributes[key]);
    }
    return node;
  }

  /** 建立空棋盤陣列 */
  function createEmptyGrid() {
    const g = [];
    for (let r = 0; r < BOARD_SIZE; r++) {
      g.push(new Array(BOARD_SIZE).fill(EMPTY));
    }
    return g;
  }

  /** 座標是否在棋盤範圍內 */
  function inBounds(r, c) {
    return r >= 0 && r < BOARD_SIZE && c >= 0 && c < BOARD_SIZE;
  }

  /* ==========================================================================
     棋盤繪製
     ========================================================================== */

  /** 繪製格線 */
  function renderGridLines() {
    gridLayer.innerHTML = "";
    for (let i = 0; i < BOARD_SIZE; i++) {
      const isEdge = i === 0 || i === BOARD_SIZE - 1;
      const sw = isEdge ? 2 : 1;
      // 水平線
      gridLayer.appendChild(createSvgElement("line", {
        x1: toPixel(0), y1: toPixel(i),
        x2: toPixel(BOARD_SIZE - 1), y2: toPixel(i),
        stroke: "#4a2e15", "stroke-width": sw,
      }));
      // 垂直線
      gridLayer.appendChild(createSvgElement("line", {
        x1: toPixel(i), y1: toPixel(0),
        x2: toPixel(i), y2: toPixel(BOARD_SIZE - 1),
        stroke: "#4a2e15", "stroke-width": sw,
      }));
    }
  }

  /** 繪製星位（天元 + 四角星位） */
  function renderStarPoints() {
    starLayer.innerHTML = "";
    const stars = [
      [3, 3], [3, 11], [7, 7], [11, 3], [11, 11],
    ];
    stars.forEach(([r, c]) => {
      starLayer.appendChild(createSvgElement("circle", {
        cx: toPixel(c), cy: toPixel(r), r: 4,
        fill: "#4a2e15",
      }));
    });
  }

  /** 繪製單顆棋子 */
  function renderPiece(r, c, player, isLatest) {
    const fillId = player === BLACK ? "url(#blackPiece)" : "url(#whitePiece)";
    const group = createSvgElement("g", { class: "piece" });
    group.appendChild(createSvgElement("circle", {
      cx: toPixel(c), cy: toPixel(r), r: STONE_RADIUS,
      fill: fillId, filter: "url(#pieceShadow)",
    }));
    pieceLayer.appendChild(group);

    // 標記最後一手
    if (isLatest) {
      markLayer.innerHTML = "";
      markLayer.appendChild(createSvgElement("circle", {
        cx: toPixel(c), cy: toPixel(r), r: 6,
        fill: "none",
        stroke: player === BLACK ? "#ffe080" : "#d03030",
        "stroke-width": 2.5,
      }));
    }
  }

  /** 重繪所有棋子（悔棋時使用） */
  function redrawAllPieces() {
    pieceLayer.innerHTML = "";
    markLayer.innerHTML = "";
    moveStack.forEach((mv, idx) => {
      renderPiece(mv.r, mv.c, mv.player, idx === moveStack.length - 1);
    });
  }

  /** 繪製勝利連線 */
  function renderWinLine(cells) {
    const first = cells[0];
    const last = cells[cells.length - 1];
    markLayer.appendChild(createSvgElement("line", {
      x1: toPixel(first.c), y1: toPixel(first.r),
      x2: toPixel(last.c), y2: toPixel(last.r),
      stroke: "#ff4444", "stroke-width": 6,
      "stroke-linecap": "round", opacity: 0.85,
    }));
  }

  /* ==========================================================================
     遊戲核心邏輯
     ========================================================================== */

  /** 重置遊戲 */
  function newGame() {
    grid = createEmptyGrid();
    moveStack = [];
    currentPlayer = BLACK;
    isGameOver = false;
    aiBusy = false;
    pieceLayer.innerHTML = "";
    markLayer.innerHTML = "";
    updateStatus();
  }

  /** 檢查是否連五 */
  function checkFiveInRow(r, c, player) {
    for (const [dr, dc] of DIRECTIONS) {
      const line = [{ r, c }];
      // 正向延伸
      let nr = r + dr, nc = c + dc;
      while (inBounds(nr, nc) && grid[nr][nc] === player) {
        line.push({ r: nr, c: nc });
        nr += dr; nc += dc;
      }
      // 反向延伸
      nr = r - dr; nc = c - dc;
      while (inBounds(nr, nc) && grid[nr][nc] === player) {
        line.unshift({ r: nr, c: nc });
        nr -= dr; nc -= dc;
      }
      if (line.length >= 5) return line;
    }
    return null;
  }

  /** 落子 */
  function makeMove(r, c) {
    if (isGameOver || !inBounds(r, c) || grid[r][c] !== EMPTY) return false;

    grid[r][c] = currentPlayer;
    moveStack.push({ r, c, player: currentPlayer });
    renderPiece(r, c, currentPlayer, true);

    // 勝負判定
    const winLine = checkFiveInRow(r, c, currentPlayer);
    if (winLine) {
      isGameOver = true;
      renderWinLine(winLine);
      const winnerName = currentPlayer === BLACK ? "黑棋" : "白棋";
      if (gameMode === "single") {
        const msg = currentPlayer === BLACK ? "你贏了！🎉" : "電腦獲勝";
        showStatus(msg, "win");
      } else {
        showStatus(winnerName + "獲勝！", "win");
      }
      return true;
    }

    // 平手判定
    if (moveStack.length === BOARD_SIZE * BOARD_SIZE) {
      isGameOver = true;
      showStatus("平手", "win");
      return true;
    }

    // 換手
    currentPlayer = currentPlayer === BLACK ? WHITE : BLACK;
    updateStatus();
    return true;
  }

  /* ==========================================================================
     狀態列
     ========================================================================== */

  function showStatus(text, cls) {
    statusBar.textContent = text;
    statusBar.className = "status-bar" + (cls ? " " + cls : "");
  }

  function updateStatus() {
    if (isGameOver) return;
    const name = currentPlayer === BLACK ? "黑棋" : "白棋";
    if (gameMode === "single") {
      if (currentPlayer === BLACK) {
        showStatus("你的回合（黑棋）", "");
      } else {
        showStatus("電腦思考中…", "thinking");
      }
    } else {
      showStatus(name + "回合", "");
    }
  }

  /* ==========================================================================
     AI 引擎
     ========================================================================== */

  /**
   * 評估某點放 player 後的連線價值
   * 依連子數與開放端數量評分
   */
  function evaluatePoint(board, r, c, player) {
    let score = 0;
    for (const [dr, dc] of DIRECTIONS) {
      let count = 1;
      let openEnds = 0;

      for (const sign of [1, -1]) {
        let nr = r + dr * sign, nc = c + dc * sign;
        while (inBounds(nr, nc) && board[nr][nc] === player) {
          count++;
          nr += dr * sign; nc += dc * sign;
        }
        if (inBounds(nr, nc) && board[nr][nc] === EMPTY) openEnds++;
      }

      // 連五
      if (count >= 5) score += 1000000;
      // 活四（兩端開放的四）
      else if (count === 4 && openEnds === 2) score += 100000;
      // 衝四（一端開放的四）
      else if (count === 4 && openEnds === 1) score += 10000;
      // 活三
      else if (count === 3 && openEnds === 2) score += 8000;
      // 眠三
      else if (count === 3 && openEnds === 1) score += 600;
      // 活二
      else if (count === 2 && openEnds === 2) score += 400;
      // 眠二
      else if (count === 2 && openEnds === 1) score += 40;
      // 單子
      else if (count === 1 && openEnds === 2) score += 15;
      else score += 3;
    }
    return score;
  }

  /** 取得候選位置（已有棋子周圍 2 格內的空點） */
  function getCandidates(board) {
    const seen = new Set();
    let hasStone = false;
    for (let r = 0; r < BOARD_SIZE; r++) {
      for (let c = 0; c < BOARD_SIZE; c++) {
        if (board[r][c] === EMPTY) continue;
        hasStone = true;
        for (let dr = -2; dr <= 2; dr++) {
          for (let dc = -2; dc <= 2; dc++) {
            const nr = r + dr, nc = c + dc;
            if (inBounds(nr, nc) && board[nr][nc] === EMPTY) {
              seen.add(nr * BOARD_SIZE + nc);
            }
          }
        }
      }
    }
    if (!hasStone) return [[7, 7]];
    return [...seen].map(k => [Math.floor(k / BOARD_SIZE), k % BOARD_SIZE]);
  }

  /** 綜合評分（攻擊 + 防守加權） */
  function rankMoves(board, self, defenseWeight) {
    const opponent = self === BLACK ? WHITE : BLACK;
    return getCandidates(board)
      .map(([r, c]) => ({
        r, c,
        score: evaluatePoint(board, r, c, self) + evaluatePoint(board, r, c, opponent) * defenseWeight,
      }))
      .sort((a, b) => b.score - a.score);
  }

  /** AI 選著 */
  function chooseAiMove() {
    const self = WHITE;
    const opponent = BLACK;

    /* --- 初級：隨機性高，防守弱 --- */
    if (aiLevel === "easy") {
      const ranked = rankMoves(grid, self, 0.4);
      const pool = ranked.slice(0, 8);
      return pool[Math.floor(Math.random() * pool.length)];
    }

    /* --- 中級：貪婪最佳，攻防均衡 --- */
    if (aiLevel === "medium") {
      const ranked = rankMoves(grid, self, 0.9);
      // 先檢查能否直接獲勝
      for (const m of ranked) {
        if (evaluatePoint(grid, m.r, m.c, self) >= 1000000) return m;
      }
      // 檢查是否需阻擋對手獲勝
      for (const m of ranked) {
        if (evaluatePoint(grid, m.r, m.c, opponent) >= 1000000) return m;
      }
      return ranked[0];
    }

    /* --- 高級：一層前瞻搜尋 --- */
    const ranked = rankMoves(grid, self, 1.0);
    // 必勝
    for (const m of ranked) {
      if (evaluatePoint(grid, m.r, m.c, self) >= 1000000) return m;
    }
    // 必擋
    for (const m of ranked) {
      if (evaluatePoint(grid, m.r, m.c, opponent) >= 1000000) return m;
    }
    // 模擬對手回應，選擇對自己最有利的著法
    let bestMove = ranked[0];
    let bestValue = -Infinity;
    const topCandidates = ranked.slice(0, 12);
    for (const m of topCandidates) {
      grid[m.r][m.c] = self;
      const opponentReply = rankMoves(grid, opponent, 1.0)[0];
      const opponentScore = opponentReply ? opponentReply.score : 0;
      const netValue = m.score - opponentScore * 0.85;
      grid[m.r][m.c] = EMPTY;
      if (netValue > bestValue) {
        bestValue = netValue;
        bestMove = m;
      }
    }
    return bestMove;
  }

  /** 執行 AI 下棋 */
  function performAiMove() {
    if (isGameOver || currentPlayer !== WHITE || gameMode !== "single") return;
    aiBusy = true;
    updateStatus();
    setTimeout(() => {
      const move = chooseAiMove();
      aiBusy = false;
      if (move) makeMove(move.r, move.c);
    }, 280);
  }

  /* ==========================================================================
     互動事件
     ========================================================================== */

  /** 棋盤點擊處理 */
  function handleBoardClick(event) {
    if (isGameOver || aiBusy) return;
    if (gameMode === "single" && currentPlayer !== BLACK) return;

    const pt = boardSvg.createSVGPoint();
    pt.x = event.clientX;
    pt.y = event.clientY;
    const loc = pt.matrixTransform(boardSvg.getScreenCTM().inverse());

    const c = Math.round((loc.x - MARGIN) / CELL_SIZE);
    const r = Math.round((loc.y - MARGIN) / CELL_SIZE);

    if (!inBounds(r, c)) return;
    // 吸附容錯：點擊位置需靠近交叉點
    if (Math.abs(loc.x - toPixel(c)) > CELL_SIZE * 0.45) return;
    if (Math.abs(loc.y - toPixel(r)) > CELL_SIZE * 0.45) return;

    if (makeMove(r, c) && gameMode === "single" && !isGameOver) {
      performAiMove();
    }
  }

  /** 悔棋 */
  function handleUndo() {
    if (aiBusy || moveStack.length === 0) return;
    // 單人模式退兩步（玩家 + 電腦），雙人退一步
    const stepsToUndo = (gameMode === "single" && moveStack.length >= 2) ? 2 : 1;
    for (let i = 0; i < stepsToUndo; i++) {
      const last = moveStack.pop();
      if (last) grid[last.r][last.c] = EMPTY;
    }
    isGameOver = false;
    if (gameMode === "single") {
      // 單人模式：悔棋後固定回到玩家（黑棋）回合
      currentPlayer = BLACK;
    } else {
      // 雙人模式：換回上一手的對方
      currentPlayer = moveStack.length === 0
        ? BLACK
        : (moveStack[moveStack.length - 1].player === BLACK ? WHITE : BLACK);
    }
    redrawAllPieces();
    updateStatus();
  }

  /** 切換對戰模式 */
  function handleModeChange(btn) {
    document.querySelectorAll("#modeToggle .toggle-btn").forEach(b => b.classList.remove("active"));
    btn.classList.add("active");
    gameMode = btn.dataset.mode;
    difficultyBlock.classList.toggle("hidden", gameMode !== "single");
    newGame();
  }

  /** 切換難度 */
  function handleDifficultyChange(btn) {
    document.querySelectorAll("#difficultyToggle .toggle-btn").forEach(b => b.classList.remove("active"));
    btn.classList.add("active");
    aiLevel = btn.dataset.difficulty;
    newGame();
  }

  /* ==========================================================================
     初始化
     ========================================================================== */

  function init() {
    boardSvg = document.getElementById("boardSvg");
    gridLayer = document.getElementById("gridLayer");
    starLayer = document.getElementById("starLayer");
    pieceLayer = document.getElementById("pieceLayer");
    markLayer = document.getElementById("markLayer");
    statusBar = document.getElementById("statusBar");
    difficultyBlock = document.getElementById("difficultyBlock");

    // 繪製棋盤
    renderGridLines();
    renderStarPoints();

    // 綁定事件
    boardSvg.addEventListener("click", handleBoardClick);
    document.getElementById("newGameBtn").addEventListener("click", newGame);
    document.getElementById("undoBtn").addEventListener("click", handleUndo);

    document.querySelectorAll("#modeToggle .toggle-btn").forEach(btn => {
      btn.addEventListener("click", () => handleModeChange(btn));
    });
    document.querySelectorAll("#difficultyToggle .toggle-btn").forEach(btn => {
      btn.addEventListener("click", () => handleDifficultyChange(btn));
    });

    // 啟動遊戲
    newGame();
  }

  // DOM 載入後初始化
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();