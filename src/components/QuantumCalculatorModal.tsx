import React, { useState } from 'react';
import { audioManager } from '../utils/audio';
import { X, Calculator, Delete, RotateCcw, Cpu } from 'lucide-react';

interface QuantumCalculatorModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const QuantumCalculatorModal: React.FC<QuantumCalculatorModalProps> = ({
  isOpen,
  onClose,
}) => {
  const [display, setDisplay] = useState('0');
  const [formula, setFormula] = useState('');
  const [memory, setMemory] = useState<number | null>(null);

  if (!isOpen) return null;

  const handleDigit = (digit: string) => {
    audioManager.playHudChirp('click');
    setDisplay((prev) => (prev === '0' || prev === 'Error' ? digit : prev + digit));
  };

  const handleOperator = (op: string) => {
    audioManager.playHudChirp('click');
    setFormula(display + ' ' + op + ' ');
    setDisplay('0');
  };

  const handleCalculate = () => {
    audioManager.playHudChirp('response');
    try {
      const fullExpression = formula + display;
      // Sanitize expression for basic math
      const sanitized = fullExpression.replace(/×/g, '*').replace(/÷/g, '/');
      if (!/^[0-9+\-*/. ()]+$/.test(sanitized)) {
        throw new Error('Invalid telemetry input');
      }
      // Safe math evaluator
      const result = Function(`'use strict'; return (${sanitized})`)();
      setDisplay(String(Number(result.toFixed(6))));
      setFormula('');
    } catch {
      setDisplay('Error');
      audioManager.playHudChirp('alert');
    }
  };

  const handleClear = () => {
    audioManager.playHudChirp('click');
    setDisplay('0');
    setFormula('');
  };

  const handleBackspace = () => {
    audioManager.playHudChirp('click');
    setDisplay((prev) => (prev.length > 1 ? prev.slice(0, -1) : '0'));
  };

  const handleScientific = (type: 'sqrt' | 'sq' | 'sin' | 'cos' | 'pi') => {
    audioManager.playHudChirp('click');
    try {
      const val = parseFloat(display);
      if (type === 'sqrt') setDisplay(String(Math.sqrt(val)));
      if (type === 'sq') setDisplay(String(val * val));
      if (type === 'sin') setDisplay(String(Math.sin((val * Math.PI) / 180).toFixed(4)));
      if (type === 'cos') setDisplay(String(Math.cos((val * Math.PI) / 180).toFixed(4)));
      if (type === 'pi') setDisplay(String(Math.PI.toFixed(6)));
    } catch {
      setDisplay('Error');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#07080A]/85 backdrop-blur-md animate-in fade-in duration-200">
      <div className="w-full max-w-sm hud-glass-modal rounded-2xl border border-[#FFB000]/35 overflow-hidden shadow-[0_0_35px_rgba(255,176,0,0.3)]">
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-[#8C5E1A]/40 bg-[#12141A]/75">
          <div className="flex items-center space-x-2">
            <Calculator className="w-4 h-4 text-[#FFB000]" />
            <span className="hud-heading text-xs font-bold text-[#FFD54F] hud-title-glow tracking-wider">
              QUANTUM CALCULATOR MK-IV
            </span>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded-md text-[#FFB000] hover:text-[#FFD54F] hover:bg-[#FFB000]/15"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Display Screen */}
        <div className="p-4 bg-[#07080A]/85 border-b border-[#8C5E1A]/40 text-right font-mono-hud space-y-1">
          <div className="text-[11px] text-[#9CA3AF] h-4 truncate">
            {formula || 'STANDBY CALCULATION MATRIX'}
          </div>
          <div className={`text-2xl sm:text-3xl font-bold tracking-wider truncate ${display === 'Error' ? 'text-[#FF3B30]' : 'text-[#FFD54F]'}`}>
            {display}
          </div>
        </div>

        {/* Keypad */}
        <div className="p-3 grid grid-cols-4 gap-1.5 font-mono-hud text-xs">
          {/* Scientific row */}
          <button
            onClick={() => handleScientific('sqrt')}
            className="p-2.5 rounded bg-[#12141A]/80 hover:bg-[#FFB000]/15 text-[#FFB000] border border-[#8C5E1A]/40"
          >
            √x
          </button>
          <button
            onClick={() => handleScientific('sq')}
            className="p-2.5 rounded bg-[#12141A]/80 hover:bg-[#FFB000]/15 text-[#FFB000] border border-[#8C5E1A]/40"
          >
            x²
          </button>
          <button
            onClick={() => handleScientific('sin')}
            className="p-2.5 rounded bg-[#12141A]/80 hover:bg-[#FFB000]/15 text-[#FFB000] border border-[#8C5E1A]/40"
          >
            sin
          </button>
          <button
            onClick={() => handleScientific('pi')}
            className="p-2.5 rounded bg-[#12141A]/80 hover:bg-[#FFB000]/15 text-[#FFB000] border border-[#8C5E1A]/40"
          >
            π
          </button>

          {/* Standard rows */}
          <button
            onClick={handleClear}
            className="p-2.5 rounded bg-[#FF3B30]/15 hover:bg-[#FF3B30]/25 text-[#FF3B30] border border-[#FF3B30]/45 font-bold"
          >
            AC
          </button>
          <button
            onClick={handleBackspace}
            className="p-2.5 rounded bg-[#12141A]/80 hover:bg-[#FFB000]/15 text-[#FFB000] border border-[#8C5E1A]/40 flex items-center justify-center"
          >
            <Delete className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => handleOperator('/')}
            className="p-2.5 rounded bg-[#FFB000]/15 hover:bg-[#FFB000]/25 text-[#FFD54F] border border-[#FFB000]/40 font-bold"
          >
            ÷
          </button>
          <button
            onClick={() => handleOperator('*')}
            className="p-2.5 rounded bg-[#FFB000]/15 hover:bg-[#FFB000]/25 text-[#FFD54F] border border-[#FFB000]/40 font-bold"
          >
            ×
          </button>

          {['7', '8', '9'].map((n) => (
            <button
              key={n}
              onClick={() => handleDigit(n)}
              className="p-3 rounded bg-[#07080A]/80 hover:bg-[#12141A] text-[#F5F2EB] border border-[#8C5E1A]/40 font-bold"
            >
              {n}
            </button>
          ))}
          <button
            onClick={() => handleOperator('-')}
            className="p-2.5 rounded bg-[#FFB000]/15 hover:bg-[#FFB000]/25 text-[#FFD54F] border border-[#FFB000]/40 font-bold"
          >
            -
          </button>

          {['4', '5', '6'].map((n) => (
            <button
              key={n}
              onClick={() => handleDigit(n)}
              className="p-3 rounded bg-[#07080A]/80 hover:bg-[#12141A] text-[#F5F2EB] border border-[#8C5E1A]/40 font-bold"
            >
              {n}
            </button>
          ))}
          <button
            onClick={() => handleOperator('+')}
            className="p-2.5 rounded bg-[#FFB000]/15 hover:bg-[#FFB000]/25 text-[#FFD54F] border border-[#FFB000]/40 font-bold"
          >
            +
          </button>

          {['1', '2', '3'].map((n) => (
            <button
              key={n}
              onClick={() => handleDigit(n)}
              className="p-3 rounded bg-[#07080A]/80 hover:bg-[#12141A] text-[#F5F2EB] border border-[#8C5E1A]/40 font-bold"
            >
              {n}
            </button>
          ))}
          <button
            onClick={handleCalculate}
            className="p-3 rounded bg-[#FFB000] hover:bg-[#FFD54F] text-[#07080A] font-bold border border-[#FFD54F] shadow-[0_0_12px_rgba(255,176,0,0.45)] row-span-2 flex items-center justify-center text-sm"
          >
            =
          </button>

          <button
            onClick={() => handleDigit('0')}
            className="col-span-2 p-3 rounded bg-[#07080A]/80 hover:bg-[#12141A] text-[#F5F2EB] border border-[#8C5E1A]/40 font-bold"
          >
            0
          </button>
          <button
            onClick={() => handleDigit('.')}
            className="p-3 rounded bg-[#07080A]/80 hover:bg-[#12141A] text-[#F5F2EB] border border-[#8C5E1A]/40 font-bold"
          >
            .
          </button>
        </div>
      </div>
    </div>
  );
};
