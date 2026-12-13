/* ==========================================================================
   신나는 구구단 모험 - 전체 동작 스크립트 (script.js)
   [보안 원칙] 해킹(XSS 스크립트 삽입) 방지를 위해 innerHTML을 절대 사용하지 않고,
   오직 안전한 textContent, createElement, 숫자 정규식 검증만 사용합니다.
   ========================================================================== */

'use strict'; // 실수로 잘못된 변수를 사용하는 것을 막아주는 안전 모드입니다.

/* --------------------------------------------------------------------------
   1. 게임 설정 및 현재 진행 상태를 기억하는 변수(상자)들
   -------------------------------------------------------------------------- */
const gameConfig = {
    selectedDans: [2, 3, 4, 5, 6, 7, 8, 9], // 현재 선택된 단 목록 (기본값: 2~9단 전체)
    isAllDan: true,                         // '전체 랜덤' 버튼이 켜져 있는지 여부
    mode: 'count',                          // 'count'(10문제 도전) 또는 'time'(60초 타임어택)
    inputType: 'choice',                    // 'choice'(객관식 클릭) 또는 'typing'(주관식 입력)
    totalQuestions: 10,                     // 10문제 도전 모드의 총 문제 수
    perQuestionSeconds: 10,                 // 10문제 도전 모드에서 한 문제당 주어지는 제한 시간(초)
    timeAttackSeconds: 60,                  // 60초 타임어택 모드의 전체 제한 시간(초)
    soundEnabled: true                      // 효과음 켜짐/꺼짐 상태
};

const gameState = {
    isPlaying: false,           // 현재 게임이 진행 중인지 여부
    isChecking: false,          // 정답 채점 연출 중 중복 클릭을 막는 안전 잠금장치
    questionNumber: 0,          // 현재 몇 번째 문제인지
    score: 0,                   // 현재 점수
    combo: 0,                   // 연속 정답 횟수 (콤보)
    maxCombo: 0,                // 이번 판 최고 콤보 기록
    correctCount: 0,            // 맞힌 문제 개수
    totalAnswered: 0,           // 지금까지 푼 전체 문제 개수
    currentDan: 2,              // 현재 문제의 앞 숫자 (단)
    currentMultiplier: 1,       // 현재 문제의 뒤 숫자 (곱하는 수)
    currentAnswer: 2,           // 현재 문제의 정답
    lastQuestionKey: '',        // 직전 문제가 또 연속으로 나오는 것을 막기 위한 기록
    wrongAnswers: [],           // 틀린 문제를 기록해 두는 배열 (오답 복습 노트용)
    remainingMs: 0,             // 현재 타이머에 남은 시간(밀리초)
    totalDurationMs: 0,         // 현재 타이머의 전체 기준 시간(밀리초)
    timerIntervalId: null,      // 실시간 타이머 반복 실행 ID
    nextQuestionTimeoutId: null // 다음 문제로 넘어가기 전 대기 타이머 ID
};

/* --------------------------------------------------------------------------
   2. 브라우저 내장 효과음 합성기 (Web Audio API - 외부 음원 파일 불필요)
   -------------------------------------------------------------------------- */
let audioCtx = null;

// 소리 장치를 안전하게 준비하는 함수
function ensureAudioContext() {
    if (!gameConfig.soundEnabled) {
        return null;
    }
    try {
        const AudioContextClass = window.AudioContext || window.webkitAudioContext;
        if (!AudioContextClass) {
            return null;
        }
        if (!audioCtx) {
            audioCtx = new AudioContextClass();
        }
        if (audioCtx.state === 'suspended') {
            audioCtx.resume();
        }
        return audioCtx;
    } catch (err) {
        // 스피커가 없는 PC에서도 게임이 멈추지 않도록 안전하게 무시합니다.
        return null;
    }
}

// 짧은 음표 하나를 부드럽게 울려주는 도우미 함수
function playTone(frequency, startTimeOffset, duration, waveType = 'sine', volume = 0.14) {
    const ctx = ensureAudioContext();
    if (!ctx) {
        return;
    }
    try {
        const oscillator = ctx.createOscillator();
        const gainNode = ctx.createGain();

        oscillator.type = waveType;
        oscillator.frequency.setValueAtTime(frequency, ctx.currentTime + startTimeOffset);

        // 소리가 뚝 끊기지 않고 맑게 사라지도록 볼륨을 부드럽게 줄입니다.
        gainNode.gain.setValueAtTime(volume, ctx.currentTime + startTimeOffset);
        gainNode.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + startTimeOffset + duration);

        oscillator.connect(gainNode);
        gainNode.connect(ctx.destination);

        oscillator.start(ctx.currentTime + startTimeOffset);
        oscillator.stop(ctx.currentTime + startTimeOffset + duration);
    } catch (err) {
        // 오디오 재생 오류가 발생해도 게임 진행에는 영향을 주지 않습니다.
    }
}

// 상황별 효과음 재생 함수 ('click', 'correct', 'wrong', 'finish')
function playSound(type) {
    if (!gameConfig.soundEnabled) {
        return;
    }
    if (type === 'click') {
        playTone(660, 0, 0.06, 'sine', 0.08);
    } else if (type === 'correct') {
        // 정답: 도 - 미 - 솔 밝게 올라가는 화음
        playTone(523.25, 0.0, 0.12, 'triangle', 0.15);
        playTone(659.25, 0.08, 0.12, 'triangle', 0.15);
        playTone(783.99, 0.16, 0.22, 'triangle', 0.16);
    } else if (type === 'wrong') {
        // 오답: 부드럽게 낮아지는 알림음
        playTone(260, 0.0, 0.14, 'sine', 0.14);
        playTone(195, 0.12, 0.24, 'sine', 0.14);
    } else if (type === 'finish') {
        // 게임 완료: 축하 팡파르
        playTone(523.25, 0.0, 0.12, 'triangle', 0.14);
        playTone(659.25, 0.1, 0.12, 'triangle', 0.14);
        playTone(783.99, 0.2, 0.12, 'triangle', 0.14);
        playTone(1046.5, 0.3, 0.32, 'triangle', 0.16);
    }
}

/* --------------------------------------------------------------------------
   3. HTML 화면 요소들을 자바스크립트로 찾아 연결하기
   -------------------------------------------------------------------------- */
const startScreen = document.getElementById('start-screen');
const gameScreen = document.getElementById('game-screen');
const resultScreen = document.getElementById('result-screen');

const soundToggleBtn = document.getElementById('sound-toggle-btn');

const btnDanAll = document.getElementById('btn-dan-all');
const danButtons = document.querySelectorAll('.dan-btn:not(#btn-dan-all)');
const modeButtons = document.querySelectorAll('.mode-btn');
const inputTypeButtons = document.querySelectorAll('.input-type-btn');
const startBtn = document.getElementById('start-btn');

const progressText = document.getElementById('progress-text');
const scoreText = document.getElementById('score-text');
const comboBadge = document.getElementById('combo-badge');
const timerBar = document.getElementById('timer-bar');
const questionCard = document.getElementById('question-card');
const questionText = document.getElementById('question-text');
const feedbackText = document.getElementById('feedback-text');

const choicesArea = document.getElementById('choices-area');
const choiceButtons = document.querySelectorAll('.choice-btn');
const typingArea = document.getElementById('typing-area');
const answerInput = document.getElementById('answer-input');
const submitAnswerBtn = document.getElementById('submit-answer-btn');
const homeBtn = document.getElementById('home-btn');

const resultTitle = document.getElementById('result-title');
const resultSubtitle = document.getElementById('result-subtitle');
const finalScore = document.getElementById('final-score');
const finalCorrect = document.getElementById('final-correct');
const finalMaxCombo = document.getElementById('final-max-combo');
const perfectMsg = document.getElementById('perfect-msg');
const wrongList = document.getElementById('wrong-list');
const retryBtn = document.getElementById('retry-btn');
const backToStartBtn = document.getElementById('back-to-start-btn');

/* --------------------------------------------------------------------------
   4. 화면 전환 및 타이머 안전 정리 도우미 함수
   -------------------------------------------------------------------------- */
function showScreen(targetScreen) {
    startScreen.classList.add('hidden');
    gameScreen.classList.add('hidden');
    resultScreen.classList.add('hidden');
    targetScreen.classList.remove('hidden');
}

// 실행 중인 모든 타이머를 깨끗하게 멈추어 중복 작동 버그를 방지합니다.
function clearAllTimers() {
    if (gameState.timerIntervalId !== null) {
        clearInterval(gameState.timerIntervalId);
        gameState.timerIntervalId = null;
    }
    if (gameState.nextQuestionTimeoutId !== null) {
        clearTimeout(gameState.nextQuestionTimeoutId);
        gameState.nextQuestionTimeoutId = null;
    }
}

/* --------------------------------------------------------------------------
   5. 시작 화면: 단 선택 및 모드 설정 버튼 동작
   -------------------------------------------------------------------------- */
soundToggleBtn.addEventListener('click', () => {
    gameConfig.soundEnabled = !gameConfig.soundEnabled;
    soundToggleBtn.textContent = gameConfig.soundEnabled ? '🔊 소리 켜짐' : '🔇 소리 꺼짐';
    if (gameConfig.soundEnabled) {
        playSound('click');
    }
});

btnDanAll.addEventListener('click', () => {
    playSound('click');
    selectAllDansMode();
});

function selectAllDansMode() {
    gameConfig.isAllDan = true;
    gameConfig.selectedDans = [2, 3, 4, 5, 6, 7, 8, 9];
    btnDanAll.classList.add('active');
    danButtons.forEach((btn) => {
        btn.classList.remove('active');
    });
}

// 개별 단(2단 ~ 9단) 버튼 클릭 시 복수 선택/해제 지원
danButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
        const danNumber = Number.parseInt(btn.dataset.dan, 10);
        if (Number.isNaN(danNumber) || danNumber < 2 || danNumber > 9) {
            return;
        }
        playSound('click');

        if (gameConfig.isAllDan) {
            gameConfig.isAllDan = false;
            gameConfig.selectedDans = [];
            btnDanAll.classList.remove('active');
        }

        if (gameConfig.selectedDans.includes(danNumber)) {
            gameConfig.selectedDans = gameConfig.selectedDans.filter((d) => d !== danNumber);
            btn.classList.remove('active');
        } else {
            gameConfig.selectedDans.push(danNumber);
            gameConfig.selectedDans.sort((a, b) => a - b);
            btn.classList.add('active');
        }

        if (gameConfig.selectedDans.length === 0) {
            selectAllDansMode();
        }
    });
});

modeButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
        const selectedMode = btn.dataset.mode;
        if (selectedMode !== 'count' && selectedMode !== 'time') {
            return;
        }
        playSound('click');
        gameConfig.mode = selectedMode;
        modeButtons.forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
    });
});

inputTypeButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
        const selectedInput = btn.dataset.input;
        if (selectedInput !== 'choice' && selectedInput !== 'typing') {
            return;
        }
        playSound('click');
        gameConfig.inputType = selectedInput;
        inputTypeButtons.forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
    });
});

/* --------------------------------------------------------------------------
   6. 타이머 막대 작동 로직 (10문제 문제별 타이머 & 60초 타임어택 공용)
   -------------------------------------------------------------------------- */
function updateTimerBarUI() {
    const ratio = gameState.totalDurationMs > 0
        ? Math.max(0, gameState.remainingMs / gameState.totalDurationMs)
        : 0;
    const percent = (ratio * 100).toFixed(1);

    timerBar.style.width = `${percent}%`;
    timerBar.classList.remove('warning', 'danger');

    if (ratio <= 0.25) {
        timerBar.classList.add('danger');
    } else if (ratio <= 0.5) {
        timerBar.classList.add('warning');
    }

    // 60초 타임어택 모드일 때는 상단 남은 시간(초) 표시도 함께 갱신합니다.
    if (gameConfig.mode === 'time') {
        const remainSec = Math.ceil(gameState.remainingMs / 1000);
        progressText.textContent = `⏱️ ${remainSec}초 남음 (${gameState.totalAnswered}문제)`;
    }
}

// 10문제 도전 모드: 각 문제마다 10초 타이머 시작
function startQuestionTimer() {
    if (gameState.timerIntervalId !== null) {
        clearInterval(gameState.timerIntervalId);
    }

    gameState.totalDurationMs = gameConfig.perQuestionSeconds * 1000;
    gameState.remainingMs = gameState.totalDurationMs;
    updateTimerBarUI();

    const tickMs = 50;
    gameState.timerIntervalId = setInterval(() => {
        if (!gameState.isPlaying || gameState.isChecking) {
            return;
        }
        gameState.remainingMs -= tickMs;
        if (gameState.remainingMs <= 0) {
            gameState.remainingMs = 0;
            updateTimerBarUI();
            clearInterval(gameState.timerIntervalId);
            gameState.timerIntervalId = null;
            handleQuestionTimeout();
        } else {
            updateTimerBarUI();
        }
    }, tickMs);
}

// 60초 타임어택 모드: 게임 전체 60초 타이머 시작
function startTimeAttackTimer() {
    if (gameState.timerIntervalId !== null) {
        clearInterval(gameState.timerIntervalId);
    }

    gameState.totalDurationMs = gameConfig.timeAttackSeconds * 1000;
    gameState.remainingMs = gameState.totalDurationMs;
    updateTimerBarUI();

    const tickMs = 100;
    gameState.timerIntervalId = setInterval(() => {
        if (!gameState.isPlaying) {
            return;
        }
        gameState.remainingMs -= tickMs;
        if (gameState.remainingMs <= 0) {
            gameState.remainingMs = 0;
            updateTimerBarUI();
            endGame();
        } else {
            updateTimerBarUI();
        }
    }, tickMs);
}

// 10문제 도전 모드에서 시간 안에 답을 못 골랐을 때의 처리
function handleQuestionTimeout() {
    if (!gameState.isPlaying || gameState.isChecking) {
        return;
    }

    gameState.isChecking = true;
    gameState.totalAnswered += 1;
    gameState.combo = 0;

    // 오답 노트에 '시간 초과'(userAnswer: null)로 기록합니다.
    gameState.wrongAnswers.push({
        dan: gameState.currentDan,
        multiplier: gameState.currentMultiplier,
        userAnswer: null,
        correctAnswer: gameState.currentAnswer
    });

    choiceButtons.forEach((btn) => {
        btn.disabled = true;
        if (Number.parseInt(btn.dataset.value, 10) === gameState.currentAnswer) {
            btn.classList.add('correct-choice');
        }
    });
    answerInput.disabled = true;
    submitAnswerBtn.disabled = true;

    playSound('wrong');
    questionCard.classList.add('shake');
    feedbackText.classList.add('wrong');
    feedbackText.textContent = `⏰ 시간 초과! 정답은 ${gameState.currentAnswer} 입니다.`;

    updateStatusBar();

    gameState.nextQuestionTimeoutId = setTimeout(() => {
        generateNextQuestion();
    }, 1250);
}

/* --------------------------------------------------------------------------
   7. 게임 시작 및 상태 표시줄 업데이트 로직
   -------------------------------------------------------------------------- */
function startGame() {
    clearAllTimers();
    playSound('click');

    gameState.isPlaying = true;
    gameState.isChecking = false;
    gameState.questionNumber = 0;
    gameState.score = 0;
    gameState.combo = 0;
    gameState.maxCombo = 0;
    gameState.correctCount = 0;
    gameState.totalAnswered = 0;
    gameState.lastQuestionKey = '';
    gameState.wrongAnswers = [];

    if (gameConfig.inputType === 'choice') {
        choicesArea.classList.remove('hidden');
        typingArea.classList.add('hidden');
    } else {
        choicesArea.classList.add('hidden');
        typingArea.classList.remove('hidden');
    }

    showScreen(gameScreen);

    // 60초 타임어택 모드는 게임 시작과 동시에 60초 전체 타이머를 가동합니다.
    if (gameConfig.mode === 'time') {
        startTimeAttackTimer();
    }

    updateStatusBar();
    generateNextQuestion();
}

function updateStatusBar() {
    if (gameConfig.mode === 'count') {
        const displayNum = Math.min(Math.max(1, gameState.questionNumber), gameConfig.totalQuestions);
        progressText.textContent = `문제 ${displayNum} / ${gameConfig.totalQuestions}`;
    } else {
        const remainSec = Math.ceil(gameState.remainingMs / 1000);
        progressText.textContent = `⏱️ ${remainSec}초 남음 (${gameState.totalAnswered}문제)`;
    }

    scoreText.textContent = `점수: ${gameState.score}점`;
    comboBadge.textContent = `🔥 ${gameState.combo} 콤보`;
}

/* --------------------------------------------------------------------------
   8. 구구단 문제 출제 및 객관식 보기 생성 로직
   -------------------------------------------------------------------------- */
function generateNextQuestion() {
    if (!gameState.isPlaying) {
        return;
    }

    // 10문제 도전 모드에서 10문제를 모두 풀었다면 결과를 보여줍니다.
    if (gameConfig.mode === 'count' && gameState.questionNumber >= gameConfig.totalQuestions) {
        endGame();
        return;
    }

    gameState.questionNumber += 1;
    gameState.isChecking = false;

    questionCard.classList.remove('pop', 'shake');
    feedbackText.classList.remove('correct', 'wrong');
    feedbackText.textContent = gameConfig.inputType === 'choice'
        ? '알맞은 정답 버튼을 눌러보세요!'
        : '정답 숫자를 입력하고 엔터(Enter)나 확인을 누르세요!';

    // 직전 문제와 중복되지 않도록 새 구구단 문제를 뽑습니다.
    let dan = 2;
    let multiplier = 1;
    let questionKey = '';
    let safetyRetry = 0;

    do {
        const randomDanIndex = Math.floor(Math.random() * gameConfig.selectedDans.length);
        dan = gameConfig.selectedDans[randomDanIndex];
        multiplier = Math.floor(Math.random() * 9) + 1;
        questionKey = `${dan}x${multiplier}`;
        safetyRetry += 1;
    } while (questionKey === gameState.lastQuestionKey && safetyRetry < 10);

    gameState.lastQuestionKey = questionKey;
    gameState.currentDan = dan;
    gameState.currentMultiplier = multiplier;
    gameState.currentAnswer = dan * multiplier;

    questionText.textContent = `${dan} × ${multiplier} = ?`;
    updateStatusBar();

    if (gameConfig.inputType === 'choice') {
        setupMultipleChoices(dan, multiplier, gameState.currentAnswer);
    } else {
        answerInput.value = '';
        answerInput.disabled = false;
        submitAnswerBtn.disabled = false;
        answerInput.focus();
    }

    // 10문제 도전 모드일 때는 매 문제마다 10초 제한 시간 막대를 새로 시작합니다.
    if (gameConfig.mode === 'count') {
        startQuestionTimer();
    }
}

// 정답과 헷갈리기 쉬운 구구단 오답 3개를 섞어 4지선다 보기를 만듭니다.
function setupMultipleChoices(dan, multiplier, correctAnswer) {
    const choiceSet = new Set([correctAnswer]);

    const smartCandidates = [
        dan * (multiplier - 1),
        dan * (multiplier + 1),
        (dan - 1) * multiplier,
        (dan + 1) * multiplier,
        correctAnswer + 1,
        correctAnswer - 1,
        correctAnswer + 2,
        correctAnswer - 2
    ].filter((num) => num >= 1 && num <= 89 && num !== correctAnswer);

    shuffleArray(smartCandidates);
    for (const candidate of smartCandidates) {
        if (choiceSet.size >= 4) {
            break;
        }
        choiceSet.add(candidate);
    }

    while (choiceSet.size < 4) {
        const randomNum = Math.floor(Math.random() * 80) + 2;
        choiceSet.add(randomNum);
    }

    const finalChoices = Array.from(choiceSet);
    shuffleArray(finalChoices);

    choiceButtons.forEach((btn, index) => {
        const choiceValue = finalChoices[index];
        btn.textContent = String(choiceValue);
        btn.dataset.value = String(choiceValue);
        btn.disabled = false;
        btn.classList.remove('correct-choice', 'wrong-choice');
    });
}

function shuffleArray(array) {
    for (let i = array.length - 1; i > 0; i -= 1) {
        const j = Math.floor(Math.random() * (i + 1));
        const temp = array[i];
        array[i] = array[j];
        array[j] = temp;
    }
}

/* --------------------------------------------------------------------------
   9. 정답 확인 및 점수/콤보 계산 로직
   -------------------------------------------------------------------------- */
function checkAnswer(userAnswer, clickedButton = null) {
    if (!gameState.isPlaying || gameState.isChecking) {
        return;
    }

    gameState.isChecking = true;
    gameState.totalAnswered += 1;

    // 10문제 도전 모드에서는 답을 고른 즉시 해당 문제의 타이머를 멈춥니다.
    if (gameConfig.mode === 'count' && gameState.timerIntervalId !== null) {
        clearInterval(gameState.timerIntervalId);
        gameState.timerIntervalId = null;
    }

    const isCorrect = (userAnswer === gameState.currentAnswer);

    choiceButtons.forEach((btn) => {
        btn.disabled = true;
    });
    answerInput.disabled = true;
    submitAnswerBtn.disabled = true;

    if (isCorrect) {
        gameState.correctCount += 1;
        gameState.combo += 1;
        if (gameState.combo > gameState.maxCombo) {
            gameState.maxCombo = gameState.combo;
        }

        const earnedPoints = 10 + (gameState.combo - 1) * 2;
        gameState.score += earnedPoints;

        playSound('correct');
        questionCard.classList.add('pop');
        feedbackText.classList.add('correct');
        feedbackText.textContent = gameState.combo >= 3
            ? `🎉 정답! ${gameState.combo}연속 콤보! (+${earnedPoints}점)`
            : `⭕ 정답이에요! 참 잘했어요! (+${earnedPoints}점)`;

        if (clickedButton) {
            clickedButton.classList.add('correct-choice');
        }

        updateStatusBar();

        gameState.nextQuestionTimeoutId = setTimeout(() => {
            generateNextQuestion();
        }, 550);
    } else {
        gameState.combo = 0;
        gameState.wrongAnswers.push({
            dan: gameState.currentDan,
            multiplier: gameState.currentMultiplier,
            userAnswer: userAnswer,
            correctAnswer: gameState.currentAnswer
        });

        playSound('wrong');
        questionCard.classList.add('shake');
        feedbackText.classList.add('wrong');
        feedbackText.textContent = `💡 아쉬워요! 정답은 ${gameState.currentAnswer} 입니다.`;

        if (gameConfig.inputType === 'choice') {
            if (clickedButton) {
                clickedButton.classList.add('wrong-choice');
            }
            choiceButtons.forEach((btn) => {
                if (Number.parseInt(btn.dataset.value, 10) === gameState.currentAnswer) {
                    btn.classList.add('correct-choice');
                }
            });
        }

        updateStatusBar();

        gameState.nextQuestionTimeoutId = setTimeout(() => {
            generateNextQuestion();
        }, 1150);
    }
}

/* --------------------------------------------------------------------------
   10. 사용자 입력 이벤트 연결 (객관식 클릭 & 주관식 키보드 입력)
   -------------------------------------------------------------------------- */
choiceButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
        const chosenNumber = Number.parseInt(btn.dataset.value, 10);
        if (!Number.isNaN(chosenNumber)) {
            checkAnswer(chosenNumber, btn);
        }
    });
});

// 주관식 입력창 보안 필터: 숫자(0~9) 외의 문자는 입력 즉시 제거합니다.
answerInput.addEventListener('input', () => {
    const cleanDigits = answerInput.value.replace(/[^0-9]/g, '');
    if (answerInput.value !== cleanDigits) {
        answerInput.value = cleanDigits;
    }
});

function handleTypingSubmit() {
    if (!gameState.isPlaying || gameState.isChecking) {
        return;
    }

    const rawText = answerInput.value.trim();
    if (!/^\d{1,3}$/.test(rawText)) {
        feedbackText.classList.remove('correct', 'wrong');
        feedbackText.textContent = '숫자로 정답을 입력해 주세요!';
        answerInput.focus();
        return;
    }

    const typedNumber = Number.parseInt(rawText, 10);
    checkAnswer(typedNumber);
}

submitAnswerBtn.addEventListener('click', handleTypingSubmit);

answerInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
        event.preventDefault();
        handleTypingSubmit();
    }
});

/* --------------------------------------------------------------------------
   11. 게임 종료 및 오답 복습 노트 생성 로직
   -------------------------------------------------------------------------- */
function renderWrongNotes() {
    // 기존 목록을 깨끗하게 비웁니다.
    wrongList.textContent = '';

    if (gameState.wrongAnswers.length === 0) {
        perfectMsg.classList.remove('hidden');
        perfectMsg.textContent = gameState.totalAnswered > 0
            ? '🌟 와아! 틀린 문제가 하나도 없어요! 완벽해요!'
            : '풀었던 문제가 없어요. 다시 한 번 도전해 볼까요?';
        return;
    }

    perfectMsg.classList.add('hidden');

    // 보안을 위해 innerHTML 대신 createElement와 textContent로 안전하게 요소를 조립합니다.
    gameState.wrongAnswers.forEach((item) => {
        const li = document.createElement('li');

        const exprSpan = document.createElement('span');
        exprSpan.className = 'wrong-expr';
        exprSpan.textContent = `${item.dan} × ${item.multiplier} = ?`;

        const detailDiv = document.createElement('div');
        detailDiv.className = 'wrong-detail';

        const userSpan = document.createElement('span');
        userSpan.className = 'wrong-user-ans';
        userSpan.textContent = item.userAnswer === null
            ? '시간 초과'
            : `내 답: ${item.userAnswer}`;

        const realSpan = document.createElement('span');
        realSpan.className = 'wrong-real-ans';
        realSpan.textContent = `정답: ${item.correctAnswer}`;

        detailDiv.appendChild(userSpan);
        detailDiv.appendChild(realSpan);

        li.appendChild(exprSpan);
        li.appendChild(detailDiv);
        wrongList.appendChild(li);
    });
}

function endGame() {
    clearAllTimers();
    gameState.isPlaying = false;
    gameState.isChecking = false;

    playSound('finish');

    finalScore.textContent = `${gameState.score}점`;
    finalCorrect.textContent = `${gameState.correctCount} / ${gameState.totalAnswered}`;
    finalMaxCombo.textContent = `${gameState.maxCombo} 콤보`;

    const accuracy = gameState.totalAnswered > 0
        ? (gameState.correctCount / gameState.totalAnswered)
        : 0;

    if (accuracy === 1 && gameState.totalAnswered > 0) {
        resultTitle.textContent = '👑 완벽한 구구단 박사!';
        resultSubtitle.textContent = '모든 문제를 정확하게 맞혔어요! 정말 대단해요!';
    } else if (accuracy >= 0.7 && gameState.totalAnswered > 0) {
        resultTitle.textContent = '🏆 참 잘했어요!';
        resultSubtitle.textContent = '조금만 더 연습하면 만점도 문제없어요!';
    } else {
        resultTitle.textContent = '🌱 멋진 도전이었어요!';
        resultSubtitle.textContent = '오답 복습 노트를 확인하고 다시 한 번 도전해 볼까요?';
    }

    renderWrongNotes();
    showScreen(resultScreen);
}

/* --------------------------------------------------------------------------
   12. 시작 / 홈 / 다시 도전 버튼 이벤트 연결
   -------------------------------------------------------------------------- */
startBtn.addEventListener('click', startGame);

homeBtn.addEventListener('click', () => {
    clearAllTimers();
    playSound('click');
    gameState.isPlaying = false;
    gameState.isChecking = false;
    showScreen(startScreen);
});

retryBtn.addEventListener('click', startGame);

backToStartBtn.addEventListener('click', () => {
    clearAllTimers();
    playSound('click');
    gameState.isPlaying = false;
    gameState.isChecking = false;
    showScreen(startScreen);
});
