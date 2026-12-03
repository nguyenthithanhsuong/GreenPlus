import asyncio
from unittest.mock import AsyncMock, patch
from uuid import uuid4
from app.knowledge import answer
from app.llm import grounded_reply
from app.schemas import ChatRequest

def test_synonym_and_mismatch_in_medium():
    faq=[{"id":"fee","question":"Phí giao hàng được tính như thế nào?","answer":"Phí tính theo khoảng cách."}]
    req=ChatRequest(store_id=uuid4(),role="customer",level="medium",question="Phí ship tính sao?",knowledge=faq)
    result=asyncio.run(answer(req)); assert result["sources"]==["fee"]; assert result["answer"]==faq[0]["answer"]
    req.question="Khi nào được hoàn tiền phí giao hàng?"
    result=asyncio.run(answer(req)); assert result["handoff"] is True; assert result["sources"]==[]

def test_external_provider_not_called_with_private_contact_details():
    with patch("app.llm._completion",new_callable=AsyncMock) as llm:
        result=asyncio.run(grounded_reply("Tôi là a@example.com, hỏi phí giao hàng","Phí tính theo khoảng cách"));assert result is None;llm.assert_not_called()
