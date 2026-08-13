from pyteal import *

"""
Inefficient Counter App (intentionally sloppy for demo purposes)
Common issues on purpose:
- Repeated App.globalGet calls instead of caching in ScratchVar
- Redundant Seq wrapping single expressions
- Using Int(0)/Int(1) comparisons instead of native boolean ops
- No short-circuiting; checks unrelated conditions before cheap ones
"""

def approval_program():
    counter_key = Bytes("counter")

    handle_creation = Seq(
        App.globalPut(counter_key, Int(0)),
        Return(Int(1))
    )

    # BAD: fetches global state 3 separate times instead of once into a ScratchVar
    handle_optin = Seq(
        Assert(App.globalGet(counter_key) >= Int(0)),
        Assert(App.globalGet(counter_key) < Int(1000000)),
        App.globalPut(counter_key, App.globalGet(counter_key) + Int(1)),
        Return(Int(1))
    )

    # BAD: expensive Txn.sender() comparison repeated across branches
    # instead of computed once into a scratch variable
    handle_increment = Seq(
        If(Txn.sender() == Global.creator_address())
        .Then(Seq(
            App.globalPut(counter_key, App.globalGet(counter_key) + Int(1)),
            Return(Int(1))
        ))
        .ElseIf(Txn.sender() == Global.creator_address())  # duplicate, dead branch
        .Then(Seq(
            App.globalPut(counter_key, App.globalGet(counter_key) + Int(2)),
            Return(Int(1))
        ))
        .Else(Return(Int(0)))
    )

    # BAD: unnecessary nested Seq around a single expression
    handle_noop = Seq(
        Seq(
            Return(Int(1))
        )
    )

    program = Cond(
        [Txn.application_id() == Int(0), handle_creation],
        [Txn.on_completion() == OnComplete.OptIn, handle_optin],
        [Txn.on_completion() == OnComplete.NoOp, handle_increment],
        [Txn.on_completion() == OnComplete.CloseOut, handle_noop],
    )

    return program

def clear_state_program():
    return Return(Int(1))

if __name__ == "__main__":
    with open("counter_approval.teal", "w") as f:
        compiled = compileTeal(approval_program(), mode=Mode.Application, version=8)
        f.write(compiled)

    with open("counter_clear.teal", "w") as f:
        compiled = compileTeal(clear_state_program(), mode=Mode.Application, version=8)
        f.write(compiled)