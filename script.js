/* ==========================================================================
   신나는 구구단·20단 모험 - 전체 동작 스크립트 (script.js)
   2단~20단 선택과 곱하는 수 범위(×9까지 / ×20까지)를 모두 지원합니다.
   [보안 원칙] 해킹(XSS 스크립트 삽입) 방지를 위해 innerHTML을 절대 사용하지 않고,
   오직 안전한 textContent, createElement, 숫자 정규식 검증만 사용합니다.
   ========================================================================== */

'use strict';

/* --------------------------------------------------------------------------
   1. 단 묶음 상수 및 게임 설정/상태 변수
   -------------------------------------------------------------------------- */
const ALL_DANS = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20];
const BASIC_DANS = [2, 3, 4, 5, 6, 7, 8, 9];
const ADVANCED_DANS = [10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20];

const gameConfig = {
    selectedDans: [...ALL_DANS],    // 현재 선택된 단 목록 (기본값: 2~20단 전체)
    activePreset: 'all',            // 'all'(2~20단), 'basic'(2~9단), 'advanced'(10~20단), 'custom'(직접 선택)
    maxMultiplier: 9,               // 뒤에 곱하는 숫자의 최대값: 9 (×1~×9) 또는 20 (×1~×20)
    mode: 'count',                  // 'count'(10문제 도전) 또는 'time'(60초 타임어택)
    inputType: 'choice',            // 'choice'(객관식 클릭) 또는 'typing'(주관식 입력)
    totalQuestions: 10,             // 10문제 도전 모드의 총 문제 수
    basicQuestionSeconds: 10,       // 한 자리 구구단 문제의 제한 시간(10초)
    advancedQuestionSeconds: 15,    // 10 이상 두 자리 곱셈 문제의 여유 제한 시간(15초)
    timeAttackSeconds: 60,          // 60초 타임어택 모드의 전체 제한 시간(60초)
    soundEnabled: true              // 효과음 켜짐/꺼짐 상태
};

const gameState = {
    isPlaying: false,
    isChecking: false,
    questionNumber: 0,
    score: 0,
    combo: 0,
    maxCombo: 0,
    correctCount: 0,
    totalAnswered: 0,
    currentDan: 2,
    currentMultiplier: 1,
    currentAnswer: 2,
    lastQuestionKey: '',
    wrongAnswers: [],
    remainingMs: 0,
    totalDurationMs: 0,
    timerIntervalId: null,
    nextQuestionTimeoutId: null
};

/* --------------------------------------------------------------------------
   2. 브라우저 내장 효과음 합성기 (Web Audio API - 외부 음원 파일 불필요)
   -------------------------------------------------------------------------- */
let audioCtx = null;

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
        return null;
    }
}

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

        gainNode.gain.setValueAtTime(volume, ctx.currentTime + startTimeOffset);
        gainNode.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + startTimeOffset + duration);

        oscillator.connect(gainNode);
        gainNode.connect(ctx.destination);

        oscillator.start(ctx.currentTime + startTimeOffset);
        oscillator.stop(ctx.currentTime + startTimeOffset + duration);
    } catch (err) {
        // 오디오 장치가 없는 환경에서도 게임이 멈추지 않도록 보호합니다.
    }
}

function playSound(type) {
    if (!gameConfig.soundEnabled) {
        return;
    }
    if (type === 'click') {
        playTone(660, 0, 0.06, 'sine', 0.08);
    } else if (type === 'correct') {
        playTone(523.25, 0.0, 0.12, 'triangle', 0.15);
        playTone(659.25, 0.08, 0.12, 'triangle', 0.15);
        playTone(783.99, 0.16, 0.22, 'triangle', 0.16);
    } else if (type === 'wrong') {
        playTone(260, 0.0, 0.14, 'sine', 0.14);
        playTone(195, 0.12, 0.24, 'sine', 0.14);
    } else if (type === 'finish') {
        playTone(523.25, 0.0, 0.12, 'triangle', 0.14);
        playTone(659.25, 0.1, 0.12, 'triangle', 0.14);
        playTone(783.99, 0.2, 0.12, 'triangle', 0.14);
        playTone(1046.5, 0.3, 0.32, 'triangle', 0.16);
    }
}

/* --------------------------------------------------------------------------
   3. HTML 화면 요소 연결하기
   -------------------------------------------------------------------------- */
const startScreen = document.getElementById('start-screen');
const gameScreen = document.getElementById('game-screen');
const resultScreen = document.getElementById('result-screen');

const soundToggleBtn = document.getElementById('sound-toggle-btn');

const selectedDanSummary = document.getElementById('selected-dan-summary');
const presetButtons = document.querySelectorAll('.preset-btn');
const unitDanButtons = document.querySelectorAll('.unit-dan-btn');
const rangeButtons = document.querySelectorAll('.range-btn');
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
   5. 시작 화면: 2~20단 선택, 곱셈 범위(×9/×20), 모드 설정 동작
   -------------------------------------------------------------------------- */
soundToggleBtn.addEventListener('click', () => {
    gameConfig.soundEnabled = !gameConfig.soundEnabled;
    soundToggleBtn.textContent = gameConfig.soundEnabled ? '🔊 소리 켜짐' : '🔇 소리 꺼짐';
    if (gameConfig.soundEnabled) {
        playSound('click');
    }
});

// 현재 어떤 단이 선택되어 있는지 소제목 옆 안내 문구를 알기 쉽게 갱신합니다.
function updateDanSummaryText() {
    if (gameConfig.activePreset === 'all') {
        selectedDanSummary.textContent = '(현재: 2~20단 전체)';
    } else if (gameConfig.activePreset === 'basic') {
        selectedDanSummary.textContent = '(현재: 구구단 2~9단)';
    } else if (gameConfig.activePreset === 'advanced') {
        selectedDanSummary.textContent = '(현재: 심화 10~20단)';
    } else {
        const listText = gameConfig.selectedDans.length <= 5
            ? `${gameConfig.selectedDans.join(', ')}단`
            : `${gameConfig.selectedDans.length}개 단 선택됨`;
        selectedDanSummary.textContent = `(현재: ${listText})`;
    }
}

// 빠른 범위 묶음 버튼(전체 2~20단 / 구구단 2~9단 / 심화 10~20단) 적용 함수
function applyDanPreset(presetName) {
    gameConfig.activePreset = presetName;

    if (presetName === 'basic') {
        gameConfig.selectedDans = [...BASIC_DANS];
    } else if (presetName === 'advanced') {
        gameConfig.selectedDans = [...ADVANCED_DANS];
    } else {
        gameConfig.activePreset = 'all';
        gameConfig.selectedDans = [...ALL_DANS];
    }

    // 묶음 버튼 선택 표시 갱신
    presetButtons.forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.preset === gameConfig.activePreset);
    });

    // 개별 단 버튼은 선택 표시를 꺼서 화면을 깔끔하게 유지합니다.
    unitDanButtons.forEach((btn) => {
        btn.classList.remove('active');
    });

    updateDanSummaryText();
}

// 빠른 범위 묶음 버튼 클릭 이벤트
presetButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
        const preset = btn.dataset.preset;
        if (preset === 'all' || preset === 'basic' || preset === 'advanced') {
            playSound('click');
            applyDanPreset(preset);
        }
    });
});

// 개별 단(2단 ~ 20단) 버튼 클릭 이벤트 (원하는 단만 여러 개 조합 가능)
unitDanButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
        const danNumber = Number.parseInt(btn.dataset.dan, 10);
        if (Number.isNaN(danNumber) || danNumber < 2 || danNumber > 20) {
            return;
        }
        playSound('click');

        // 묶음 프리셋 상태였다면 개별 선택 모드로 전환합니다.
        if (gameConfig.activePreset !== 'custom') {
            gameConfig.activePreset = 'custom';
            gameConfig.selectedDans = [];
            presetButtons.forEach((pBtn) => pBtn.classList.remove('active'));
        }

        if (gameConfig.selectedDans.includes(danNumber)) {
            gameConfig.selectedDans = gameConfig.selectedDans.filter((d) => d !== danNumber);
            btn.classList.remove('active');
        } else {
            gameConfig.selectedDans.push(danNumber);
            gameConfig.selectedDans.sort((a, b) => a - b);
            btn.classList.add('active');
        }

        // 모든 개별 단을 해제하면 안전하게 '전체 (2~20단)'으로 되돌립니다.
        if (gameConfig.selectedDans.length === 0) {
            applyDanPreset('all');
        } else {
            updateDanSummaryText();
        }
    });
});

// 뒤에 곱하는 숫자 범위 선택 (× 9까지 / × 20까지)
rangeButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
        const maxMul = Number.parseInt(btn.dataset.maxMul, 10);
        if (maxMul !== 9 && maxMul !== 20) {
            return;
        }
        playSound('click');
        gameConfig.maxMultiplier = maxMul;
        rangeButtons.forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
    });
});

// 게임 진행 방식 선택 (10문제 도전 / 60초 타임어택)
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

// 정답 입력 방식 선택 (객관식 / 주관식)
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
   6. 타이머 막대 작동 로직 (두 자리 곱셈은 암산 시간을 배려해 15초 부여)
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

    if (gameConfig.mode === 'time') {
        const remainSec = Math.ceil(gameState.remainingMs / 1000);
        progressText.textContent = `⏱️ ${remainSec}초 남음 (${gameState.totalAnswered}문제)`;
    }
}

function startQuestionTimer() {
    if (gameState.timerIntervalId !== null) {
        clearInterval(gameState.timerIntervalId);
    }

    // 10단 이상이거나 곱하는 수가 10 이상이면 암산 시간 15초, 기본 구구단은 10초 부여
    const isTwoDigitProblem = (gameState.currentDan >= 10 || gameState.currentMultiplier >= 10);
    const limitSeconds = isTwoDigitProblem
        ? gameConfig.advancedQuestionSeconds
        : gameConfig.basicQuestionSeconds;

    gameState.totalDurationMs = limitSeconds * 1000;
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

function handleQuestionTimeout() {
    if (!gameState.isPlaying || gameState.isChecking) {
        return;
    }

    gameState.isChecking = true;
    gameState.totalAnswered += 1;
    gameState.combo = 0;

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
   8. 2~20단 문제 출제 및 두 자리 곱셈 맞춤형 4지선다 보기 생성
   -------------------------------------------------------------------------- */
function generateNextQuestion() {
    if (!gameState.isPlaying) {
        return;
    }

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

    let dan = 2;
    let multiplier = 1;
    let questionKey = '';
    let safetyRetry = 0;

    // 선택한 단(2~20단)과 곱하는 수 범위(1~9 또는 1~20) 안에서 직전 문제와 겹치지 않게 출제
    do {
        const randomDanIndex = Math.floor(Math.random() * gameConfig.selectedDans.length);
        dan = gameConfig.selectedDans[randomDanIndex];
        multiplier = Math.floor(Math.random() * gameConfig.maxMultiplier) + 1;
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

    if (gameConfig.mode === 'count') {
        startQuestionTimer();
    }
}

// 20x20(=400)까지 자연스럽고 교육적인 오답 보기를 생성합니다.
function setupMultipleChoices(dan, multiplier, correctAnswer) {
    const choiceSet = new Set([correctAnswer]);

    // 일의 자리만 보고 찍지 못하도록 십의 자리 차이(±10, ±20)와 인접 단 곱셈 값을 함께 구성합니다.
    const smartCandidates = [
        dan * (multiplier - 1),
        dan * (multiplier + 1),
        (dan - 1) * multiplier,
        (dan + 1) * multiplier,
        correctAnswer + 10,
        correctAnswer - 10,
        correctAnswer + 20,
        correctAnswer - 20,
        correctAnswer + 1,
        correctAnswer - 1,
        correctAnswer + 2,
        correctAnswer - 2
    ].filter((num) => num >= 1 && num <= 450 && num !== correctAnswer);

    shuffleArray(smartCandidates);
    for (const candidate of smartCandidates) {
        if (choiceSet.size >= 4) {
            break;
        }
        choiceSet.add(candidate);
    }

    // 혹시 4개가 덜 찼을 경우 정답 근처 범위의 숫자로 자연스럽게 채웁니다.
    const minFallback = Math.max(2, correctAnswer - 25);
    const maxFallback = Math.min(440, correctAnswer + 25);
    while (choiceSet.size < 4) {
        const span = Math.max(10, maxFallback - minFallback + 1);
        const randomNum = Math.floor(Math.random() * span) + minFallback;
        if (randomNum !== correctAnswer) {
            choiceSet.add(randomNum);
        }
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
   9. 정답 확인 및 점수/콤보 계산 (10단 이상 심화 문제는 보너스 점수 부여!)
   -------------------------------------------------------------------------- */
function checkAnswer(userAnswer, clickedButton = null) {
    if (!gameState.isPlaying || gameState.isChecking) {
        return;
    }

    gameState.isChecking = true;
    gameState.totalAnswered += 1;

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

        // 기본 10점 (10단 이상 또는 ×10 이상 두 자리 문제는 심화 보너스 15점!) + 콤보 보너스
        const isAdvancedProblem = (gameState.currentDan >= 10 || gameState.currentMultiplier >= 10);
        const basePoints = isAdvancedProblem ? 15 : 10;
        const earnedPoints = basePoints + (gameState.combo - 1) * 2;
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
    wrongList.textContent = '';

    if (gameState.wrongAnswers.length === 0) {
        perfectMsg.classList.remove('hidden');
        perfectMsg.textContent = gameState.totalAnswered > 0
            ? '🌟 와아! 틀린 문제가 하나도 없어요! 완벽해요!'
            : '풀었던 문제가 없어요. 다시 한 번 도전해 볼까요?';
        return;
    }

    perfectMsg.classList.add('hidden');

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
        resultTitle.textContent = '👑 완벽한 20단 곱셈 박사!';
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
